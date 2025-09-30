let userId = window.CURRENT_USER_ID;
const API_BASE_URL = (window.APP_CONFIG && window.APP_CONFIG.API_BASE_URL) || '';

let currentStep = 0;
let scores = { cognitive: 0, speech: 0, puzzle: 0, behavior: 0 };
let baseline = {};
let recognition;
let reactionTimeout = null;
let reactionStart;
let currentNumbers = [];
let speechStartTime;
let speechTimer;
let puzzleAnimals = [];
let puzzleOrder = [];
let puzzleScore = 0;
let isAdvancing = false; // debounce guard for nextStep
let isUIInitialized = false; // guard to avoid duplicate bindings

const steps = [
    { title: 'Cognitive Test: Listen and Repeat Numbers', content: '<div id="cognitiveTest"><p>Listen carefully to the numbers I will speak, then type them back.</p><div id="numberDisplay" style="font-size: 2rem; font-weight: bold; color: #667eea; margin: 20px 0; min-height: 50px;"></div><button id="playNumbers" class="btn-primary">🎵 Play Numbers</button><br><br><input id="digitInput" type="text" placeholder="Type the numbers you heard" style="margin: 10px 0;"><button id="submitDigits">✅ Submit Answer</button></div>' },
    { title: 'Speech Test: Describe your day', content: 'Speak for exactly 30 seconds about your daily routine in any language.<br><div id="speechTimer" style="font-size: 1.5rem; font-weight: bold; color: #667eea; margin: 10px 0;">30</div><div id="transcript"></div><div id="translation"></div><div id="speechAnalysis"></div>' },
    { title: 'Fun Puzzle: Find the Animals', content: '<div id="puzzleContainer"><p>Find the cute animals in this 3x3 grid! Click on them in order.</p><div id="puzzleGrid" style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; max-width: 300px; margin: 20px auto;"></div><div id="puzzleScore" style="text-align: center; margin: 10px 0;"></div></div>' },
    { title: 'Behavior Test: Reaction & Mood', content: 'Click the button when it turns green.<br><button id="reactionBtn" style="background:grey">Wait...</button><br><br>Today\'s mood: <span id="moodValue">Neutral</span><br><div id="moodBar" style="width: 100%; height: 20px; background: linear-gradient(to right, #dc3545, #ffc107, #28a745); border-radius: 10px; margin: 10px 0; position: relative;"><div id="moodIndicator" style="position: absolute; top: -5px; width: 20px; height: 30px; background: #333; border-radius: 50%; left: 50%; transform: translateX(-50%);"></div></div><input type="range" id="moodSlider" min="1" max="5" value="3" style="width: 100%;">' }
];

const prompts = {
    en: { welcome: 'Welcome to DementiaGuard', digits: 'Listen and repeat the digits', speech: 'Describe your daily routine', puzzle: 'Find the animals in the correct order', behavior: 'Click when the button turns green' },
    hi: { welcome: 'डिमेंशियागार्ड में आपका स्वागत है', digits: 'सुनें और अंकों को दोहराएं', speech: 'अपनी दैनिक दिनचर्या का वर्णन करें', puzzle: 'जानवरों को सही क्रम में ढूंढें', behavior: 'बटन हरा होने पर क्लिक करें' }
};
let lang = navigator.language.includes('hi') ? 'hi' : 'en';

document.addEventListener('DOMContentLoaded', () => {
    if (!userId) {
        window.location.href = '/login';
    } else {
        initAssessmentUI();
        fetchBaseline();
    }
});

// Fallback: Try to initialize after a delay if DOMContentLoaded didn't work
setTimeout(() => {
    if (!isUIInitialized && document.getElementById('startBtn')) {
        console.log('Fallback initialization...');
        initAssessmentUI();
    }
}, 500);

function initAssessmentUI() {
    if (isUIInitialized) {
        return;
    }
    console.log('Initializing assessment UI...');
    const startBtn = document.getElementById('startBtn');
    const onboarding = document.getElementById('onboarding');
    const assessment = document.getElementById('assessment');
    const langToggle = document.getElementById('langToggle');
    
    if (!startBtn || !onboarding || !assessment) {
        console.error('Missing DOM elements:', { startBtn, onboarding, assessment });
        // Try again after a short delay
        setTimeout(initAssessmentUI, 100);
        return;
    }
    
    console.log('DOM elements found, setting up event listeners...');
    
    // Set up event listeners
    // Ensure single binding
    startBtn.onclick = null;
    startBtn.addEventListener('click', startAssessment, { once: false });
    document.getElementById('nextBtn').onclick = nextStep;
    document.getElementById('recordBtn').onclick = toggleSpeech;
    document.getElementById('submitBehavior').onclick = submitBehavior;
    document.getElementById('newSession').onclick = () => location.reload();
    document.getElementById('moodSlider').oninput = updateMood;
    
    if (langToggle) {
        langToggle.onclick = toggleLanguage;
    }
    
    isUIInitialized = true;
    console.log('Assessment UI initialized successfully');
}

function toggleLanguage() {
    lang = lang === 'en' ? 'hi' : 'en';
    const langToggle = document.getElementById('langToggle');
    if (langToggle) {
        langToggle.textContent = `Toggle Language (${lang === 'en' ? 'Hindi' : 'English'})`;
    }
    // This is a user-initiated event, so it's safe to speak
    speak(prompts[lang].welcome);
    if (currentStep >= 0) loadStep(currentStep);
}

function speak(text) {
    try {
        if (!window.speechSynthesis) return;
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = lang;
        window.speechSynthesis.speak(utterance);
    } catch (e) {
        // silently ignore speech errors
    }
}

// Generate random numbers for cognitive test
function generateRandomNumbers() {
    const length = Math.floor(Math.random() * 3) + 4; // 4-6 numbers
    currentNumbers = [];
    for (let i = 0; i < length; i++) {
        currentNumbers.push(Math.floor(Math.random() * 10));
    }
    return currentNumbers;
}

// Speak numbers with pauses
function speakNumbers(numbers) {
    const numberText = numbers.join(' ');
    const utterance = new SpeechSynthesisUtterance(numberText);
    utterance.lang = 'en-US';
    utterance.rate = 0.8; // Slower for clarity
    utterance.pitch = 1.0;
    speechSynthesis.speak(utterance);
}

// Play numbers for cognitive test
function playNumbers() {
    const numbers = generateRandomNumbers();
    const numberDisplay = document.getElementById('numberDisplay');
    if (numberDisplay) {
        numberDisplay.innerHTML = numbers.join(' - ');
    }
    speakNumbers(numbers);
}

function fetchBaseline() {
    if (!userId) return;
    fetch(`${API_BASE_URL}/api/get_sessions/${userId}`)
        .then(res => res.json())
        .then(data => {
            if (data.records && data.records.length > 0) {
                baseline = {
                    cognitive: data.records.reduce((sum, r) => sum + r.cognitive, 0) / data.records.length,
                    speech: data.records.reduce((sum, r) => sum + r.speech, 0) / data.records.length,
                    behavior: data.records.reduce((sum, r) => sum + r.behavior, 0) / data.records.length
                };
            }
        })
        .catch(err => console.error('Baseline fetch error:', err));
}

function startAssessment() {
    console.log('Start assessment button clicked!');
    const onboarding = document.getElementById('onboarding');
    const assessment = document.getElementById('assessment');
    if (!onboarding || !assessment) {
        console.error('Onboarding or assessment section not found');
        return;
    }
    if (assessment.classList.contains('active')) {
        // Already started; avoid double-start
        return;
    }
    console.log('Switching to assessment view...');
    onboarding.classList.remove('active');
    assessment.classList.add('active');
    // First speech after user activation (safe with permissions)
    speak(prompts[lang].welcome);
    loadStep(0);
}

function loadStep(step) {
    currentStep = step;
    // Cleanup: stop any timers/recognition and reaction timeouts from previous step
    try {
        if (speechTimer) { clearInterval(speechTimer); speechTimer = null; }
        if (recognition) { recognition.onresult = null; recognition.onerror = null; recognition.stop(); recognition = null; }
    } catch (e) { /* noop */ }
    if (reactionTimeout) { clearTimeout(reactionTimeout); reactionTimeout = null; }
    const stepTitle = document.getElementById('stepTitle');
    const content = document.getElementById('content');
    const progress = document.getElementById('progress');
    const recordBtn = document.getElementById('recordBtn');
    if (!stepTitle || !content || !progress || !recordBtn) {
        console.error('Missing step elements');
        return;
    }
    stepTitle.innerText = steps[step].title;
    content.innerHTML = steps[step].content;
    setTimeout(() => {
        progress.style.width = `${(step + 1) * 25}%`; // 4 steps now
        recordBtn.style.display = step === 1 ? 'inline' : 'none';
        
        // Attach event listeners to dynamically created elements
        const submitDigitsBtn = document.getElementById('submitDigits');
        if (submitDigitsBtn) {
            submitDigitsBtn.onclick = checkDigits;
        }
        
        const playNumbersBtn = document.getElementById('playNumbers');
        if (playNumbersBtn) {
            playNumbersBtn.onclick = playNumbers;
        }
        
        const nextBtn = document.getElementById('nextBtn');

        if (step === 1) {
            // Speech step: auto-start recording and disable Next while recording
            setupSpeechTimer();
            if (nextBtn) nextBtn.disabled = true;
            try {
                toggleSpeech();
            } catch (e) {
                console.warn('Auto-start speech failed, awaiting user gesture', e);
                if (nextBtn) nextBtn.disabled = false;
            }
        } else if (step === 2) {
            setupPuzzle();
            if (nextBtn) nextBtn.disabled = false;
        } else if (step === 3) {
            // Ensure instruction text is visible and button exists
            const holder = document.getElementById('content');
            if (holder && !holder.querySelector('#reactionInstructions')) {
                const info = document.createElement('div');
                info.id = 'reactionInstructions';
                info.style.cssText = 'margin-bottom:8px; color:#334155; font-weight:600;';
                info.textContent = 'Click the button when it turns green.';
                holder.prepend(info);
            }

            // Guard: if reaction button is missing for any reason, inject it
            if (!document.getElementById('reactionBtn')) {
                if (holder) {
                    const btn = document.createElement('button');
                    btn.id = 'reactionBtn';
                    btn.style.background = 'grey';
                    btn.style.fontSize = '18px';
                    btn.style.padding = '14px 20px';
                    btn.textContent = 'Wait...';
                    holder.prepend(btn);
                }
            }

            // Initialize behavior UI
            startReactionTest();
            setupMoodBar();
            if (nextBtn) nextBtn.disabled = false;
        }
    }, 100);
}

function checkDigits() {
    console.log('Checking digits...');
    const input = (document.getElementById('digitInput')?.value || '').trim();
    const correct = currentNumbers.join('');
    const userInput = input.replace(/\s+/g, ''); // Remove spaces
    
    console.log('Expected:', correct);
    console.log('User input:', userInput);
    
    // Validation: ensure a number sequence has been played and input provided
    if (!correct || correct.length === 0) {
        const numberDisplay = document.getElementById('numberDisplay');
        if (numberDisplay) {
            numberDisplay.innerHTML = '<span style="color:#dc3545;">Please click "Play Numbers" first and then enter what you heard.</span>';
        }
        return;
    }
    if (!userInput) {
        const numberDisplay = document.getElementById('numberDisplay');
        if (numberDisplay) {
            numberDisplay.innerHTML = '<span style="color:#ffc107;">You did not enter any digits. You can try again or click Next to skip (score will be 0).</span>';
        }
        scores.cognitive = 0;
        return;
    }

    // Calculate accuracy safely
    let accuracy = 0;
    if (userInput === correct) {
        accuracy = 100;
    } else {
        // Calculate partial credit for correct digits in sequence
        let correctCount = 0;
        const minLength = Math.min(userInput.length, correct.length);
        for (let i = 0; i < minLength; i++) {
            if (userInput[i] === correct[i]) {
                correctCount++;
            }
        }
        // Guard against divide-by-zero
        accuracy = correct.length > 0 ? (correctCount / correct.length) * 100 : 0;
    }
    
    scores.cognitive = Math.round(accuracy);
    console.log('Cognitive score:', scores.cognitive);
    
    // Show feedback
    const numberDisplay = document.getElementById('numberDisplay');
    if (numberDisplay) {
        numberDisplay.innerHTML = `
            <div style="color: ${accuracy >= 80 ? '#28a745' : accuracy >= 60 ? '#ffc107' : '#dc3545'};">
                ${accuracy >= 80 ? '✅ Excellent!' : accuracy >= 60 ? '⚠️ Good' : '❌ Needs Practice'}<br>
                Accuracy: ${Math.round(accuracy)}%
            </div>
        `;
    }
    
    setTimeout(() => nextStep(), 2000);
}

// Make checkDigits globally accessible
window.checkDigits = checkDigits;

// Setup 30-second speech timer
function setupSpeechTimer() {
    const timerElement = document.getElementById('speechTimer');
    if (timerElement) {
        timerElement.innerHTML = '30';
    }
}

function toggleSpeech() {
    // Check Web Speech API support
    const SpeechAPI = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechAPI) {
        const t = document.getElementById('transcript');
        if (t) t.innerHTML = 'Speech recognition is not supported in this browser. You can proceed to the next step.';
        const nextBtn = document.getElementById('nextBtn');
        if (nextBtn) nextBtn.disabled = false;
        scores.speech = 0;
        return;
    }
    if (!recognition) {
        recognition = new SpeechAPI();
        // Use browser language; 'auto' is not valid for Web Speech API
        recognition.lang = navigator.language || 'en-US';
        recognition.maxAlternatives = 3;
        recognition.continuous = true; // Changed to continuous for 30 seconds
        recognition.interimResults = true;
        
        speechStartTime = Date.now();
        let fullTranscript = '';
        
        // Start 30-second timer
        startSpeechTimer();
        
        recognition.onresult = (event) => {
            let interimTranscript = '';
            for (let i = event.resultIndex; i < event.results.length; i++) {
                const transcript = event.results[i][0].transcript;
                if (event.results[i].isFinal) {
                    fullTranscript += transcript + ' ';
                } else {
                    interimTranscript += transcript;
                }
            }
            
            // Update transcript display
            document.getElementById('transcript').innerHTML = `
                <strong>Original (${getLanguageName(recognition.lang)}):</strong><br>
                ${fullTranscript}<br>
                <em>${interimTranscript}</em>
            `;
        };
        
        recognition.onerror = (event) => {
            console.error('Speech recognition error:', event.error);
            const t = document.getElementById('transcript');
            if (t) t.innerHTML = 'Speech not available: ' + event.error + '. Click "Record Speech" to try again.';
            // Re-enable controls so user can proceed
            const nextBtn = document.getElementById('nextBtn');
            if (nextBtn) nextBtn.disabled = false;
            recognition && recognition.stop();
            recognition = null;
        };
        
        try {
            recognition.start();
        } catch (err) {
            console.warn('recognition.start() threw:', err);
            const nextBtn = document.getElementById('nextBtn');
            if (nextBtn) nextBtn.disabled = false;
        }
        document.getElementById('recordBtn').innerText = '⏹️ Stop Recording';
    } else {
        stopSpeechRecording();
    }
}

function startSpeechTimer() {
    let timeLeft = 30;
    const timerElement = document.getElementById('speechTimer');
    
    speechTimer = setInterval(() => {
        timeLeft--;
        if (timerElement) {
            timerElement.innerHTML = timeLeft;
            timerElement.style.color = timeLeft <= 5 ? '#dc3545' : '#667eea';
        }
        
        if (timeLeft <= 0) {
            stopSpeechRecording();
        }
    }, 1000);
}

function stopSpeechRecording() {
    if (speechTimer) {
        clearInterval(speechTimer);
    }
    
    if (recognition) {
        recognition.stop();
        recognition = null;
    }
    
    document.getElementById('recordBtn').innerText = '🎤 Record Speech';
    const nextBtn = document.getElementById('nextBtn');
    if (nextBtn) nextBtn.disabled = false; // Re-enable Next after recording
    
    // Process the final transcript
    setTimeout(() => {
        processSpeechResults();
    }, 1000);
}

function processSpeechResults() {
    const transcriptElement = document.getElementById('transcript');
    const fullTranscript = transcriptElement ? transcriptElement.textContent : '';
    
    if (fullTranscript.trim()) {
        // Translate to English
        translateToEnglish(fullTranscript, 'auto').then(translation => {
            document.getElementById('translation').innerHTML = `
                <strong>English Translation:</strong><br>
                ${translation}
            `;
            
            // Analyze speech
            const analysis = analyzeSpeech(fullTranscript, translation);
            document.getElementById('speechAnalysis').innerHTML = `
                <strong>Analysis:</strong><br>
                ${analysis}
            `;
            
            scores.speech = calculateSpeechScore(fullTranscript, translation, 0.8);
        });
    } else {
        document.getElementById('translation').innerHTML = 'No speech detected. Please try again.';
        scores.speech = 0;
    }
}

// Get language name from code
function getLanguageName(langCode) {
    const languages = {
        'en-US': 'English',
        'es-ES': 'Spanish',
        'fr-FR': 'French',
        'de-DE': 'German',
        'it-IT': 'Italian',
        'pt-PT': 'Portuguese',
        'ru-RU': 'Russian',
        'ja-JP': 'Japanese',
        'ko-KR': 'Korean',
        'zh-CN': 'Chinese',
        'hi-IN': 'Hindi',
        'ar-SA': 'Arabic'
    };
    return languages[langCode] || langCode;
}

// Translate text to English using a simple approach
async function translateToEnglish(text, sourceLang) {
    // For demo purposes, we'll use a simple approach
    // In production, you'd use Google Translate API or similar
    try {
        // Simple keyword-based translation for common phrases
        const translations = {
            'hola': 'hello',
            'buenos días': 'good morning',
            'buenas tardes': 'good afternoon',
            'buenas noches': 'good evening',
            'gracias': 'thank you',
            'por favor': 'please',
            'adiós': 'goodbye',
            'cómo estás': 'how are you',
            'muy bien': 'very well',
            'mal': 'bad',
            'trabajo': 'work',
            'casa': 'home',
            'familia': 'family',
            'comida': 'food',
            'agua': 'water',
            'tiempo': 'time',
            'día': 'day',
            'noche': 'night',
            'mañana': 'morning',
            'tarde': 'afternoon'
        };
        
        let translated = text.toLowerCase();
        for (const [spanish, english] of Object.entries(translations)) {
            translated = translated.replace(new RegExp(spanish, 'gi'), english);
        }
        
        return translated;
    } catch (error) {
        console.error('Translation error:', error);
        return text; // Return original if translation fails
    }
}

// Analyze speech content
function analyzeSpeech(original, translation) {
    const words = translation.toLowerCase().split(/\s+/).filter(w => w.length > 0);
    const uniqueWords = new Set(words).size;
    const diversity = words.length > 0 ? (uniqueWords / words.length) : 0;
    
    let analysis = [];
    
    // Word count analysis
    if (words.length === 0) {
        analysis.push('⚠️ No speech detected');
    } else if (words.length < 10) {
        analysis.push('⚠️ Short response - try to speak more');
    } else if (words.length > 50) {
        analysis.push('✅ Good length response');
    }
    
    // Vocabulary diversity
    if (words.length === 0) {
        // skip diversity feedback when no words
    } else if (diversity < 0.3) {
        analysis.push('⚠️ Low vocabulary diversity');
    } else if (diversity > 0.6) {
        analysis.push('✅ Rich vocabulary');
    }
    
    // Content analysis
    const dailyWords = ['morning', 'work', 'home', 'eat', 'sleep', 'walk', 'read', 'watch', 'cook', 'clean'];
    const dailyMentions = dailyWords.filter(word => translation.toLowerCase().includes(word)).length;
    
    if (dailyMentions > 3) {
        analysis.push('✅ Good description of daily activities');
    } else if (dailyMentions === 0) {
        analysis.push('⚠️ Try to describe more daily activities');
    }
    
    return analysis.join('<br>');
}

function calculateSpeechScore(transcript, translation, confidence) {
    const words = translation.toLowerCase().split(/\s+/).filter(w => w);
    const uniqueWords = new Set(words).size;
    const diversity = words.length > 0 ? (uniqueWords / words.length) : 0;
    
    let score = 0;
    
    // Base score from vocabulary diversity (40% of total)
    score += Math.min(diversity * 100, 40);
    
    // Confidence score (30% of total)
    score += (confidence || 0.5) * 30;
    
    // Length score (20% of total)
    if (words.length >= 20) {
        score += 20;
    } else if (words.length >= 10) {
        score += 15;
    } else if (words.length >= 5) {
        score += 10;
    }
    
    // Content relevance (10% of total)
    const dailyWords = ['morning', 'work', 'home', 'eat', 'sleep', 'walk', 'read', 'watch', 'cook', 'clean', 'family', 'time', 'day'];
    const dailyMentions = dailyWords.filter(word => translation.toLowerCase().includes(word)).length;
    score += Math.min(dailyMentions * 2, 10);
    
    // Ensure finite number
    if (!Number.isFinite(score)) score = 0;
    return Math.round(Math.min(Math.max(score, 0), 100));
}

function startReactionTest() {
    const btn = document.getElementById('reactionBtn');
    if (!btn) {
        console.error('Reaction button not found');
        return;
    }
    // Clear any previous pending timeout to avoid multiple triggers
    if (reactionTimeout) {
        clearTimeout(reactionTimeout);
        reactionTimeout = null;
    }
    // Reset initial state
    btn.style.background = 'grey';
    btn.textContent = 'Wait...';
    btn.onclick = null;

    reactionTimeout = setTimeout(() => {
        btn.style.background = 'green';
        btn.textContent = 'Click Now!';
        reactionStart = Date.now();
        btn.onclick = () => {
            const reactionTime = Date.now() - reactionStart;
            const reactionScore = calculateReactionScore(reactionTime);
            scores.behavior = reactionScore;
            
            // Show feedback
            btn.innerHTML = `
                Reaction Time: ${reactionTime}ms<br>
                Score: ${reactionScore}%
            `;
            btn.style.background = reactionScore >= 70 ? '#28a745' : reactionScore >= 50 ? '#ffc107' : '#dc3545';
        };
    }, Math.random() * 2000 + 1000);
}

function calculateReactionScore(reactionTime) {
    // Honest scoring based on reaction time
    if (reactionTime < 200) {
        return 100; // Excellent
    } else if (reactionTime < 400) {
        return 90; // Very good
    } else if (reactionTime < 600) {
        return 80; // Good
    } else if (reactionTime < 800) {
        return 70; // Average
    } else if (reactionTime < 1000) {
        return 60; // Below average
    } else if (reactionTime < 1500) {
        return 50; // Poor
    } else {
        return 30; // Very poor
    }
}

function setupMoodBar() {
    const moodSlider = document.getElementById('moodSlider');
    const moodIndicator = document.getElementById('moodIndicator');
    const moodValue = document.getElementById('moodValue');
    
    if (moodSlider && moodIndicator && moodValue) {
        moodSlider.addEventListener('input', updateMood);
        updateMood(); // Initial call
    }
}

function updateMood() {
    const val = document.getElementById('moodSlider').value;
    const labels = ['Very Low', 'Low', 'Neutral', 'Good', 'Very Good'];
    const colors = ['#dc3545', '#ff6b6b', '#ffc107', '#28a745', '#20c997'];
    
    const moodValueElement = document.getElementById('moodValue');
    const moodIndicator = document.getElementById('moodIndicator');
    
    if (moodValueElement) {
        moodValueElement.innerText = labels[val - 1];
        moodValueElement.style.color = colors[val - 1];
    }
    
    if (moodIndicator) {
        const percentage = ((val - 1) / 4) * 100;
        moodIndicator.style.left = `${percentage}%`;
        moodIndicator.style.background = colors[val - 1];
    }
    
    // Honest mood scoring (affects behavior score)
    const moodScore = val * 20; // 20, 40, 60, 80, 100
    const currentBehavior = scores.behavior || 0;
    
    // Combine reaction time and mood (70% reaction, 30% mood)
    if (currentBehavior > 0) {
        scores.behavior = Math.round((currentBehavior * 0.7) + (moodScore * 0.3));
    } else {
        scores.behavior = moodScore;
    }
}

function nextStep() {
    if (isAdvancing) return; // debounce
    isAdvancing = true;
    // Graceful skip handling: warn if skipping without recording anything
    if (currentStep === 0 && (scores.cognitive === 0) && (currentNumbers?.length || 0) > 0) {
        // User attempted digits but got 0; allow skip silently
    }
    if (currentStep === 1 && typeof scores.speech !== 'number') {
        scores.speech = 0; // ensure numeric
    }
    if (currentStep === 2 && typeof scores.puzzle !== 'number') {
        scores.puzzle = 0; // ensure numeric
    }

    if (currentStep < 3) loadStep(currentStep + 1);
    else {
        document.getElementById('assessment').classList.remove('active');
        document.getElementById('behavior').classList.add('active');
    }
    // Release debounce after a short delay to prevent double-increment
    setTimeout(() => { isAdvancing = false; }, 350);
}

function submitBehavior() {
    document.getElementById('behavior').classList.remove('active');
    document.getElementById('report').classList.add('active');
    
    // Calculate honest overall score (including puzzle)
    const overallScore = Math.round((scores.cognitive + scores.speech + scores.puzzle + scores.behavior) / 4);
    
    // Generate detailed analysis
    const analysis = generateDetailedAnalysis();
    
    fetch(`${API_BASE_URL}/api/generate_report`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_scores: scores })
    }).then(res => res.json()).then(data => {
        const isHealthy = overallScore >= 70;
        const conclusionMsg = isHealthy ? 'Safe / Healthy' : 'At Risk / Consult a doctor';
        document.getElementById('riskDisplay').innerHTML = `
            <div style="text-align: center; padding: 20px;">
                <h3 style="color: #667eea; margin-bottom: 20px;">📊 Your Assessment Results</h3>
                
                <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 20px; margin: 20px 0;">
                    <div style="background: #f8f9fa; padding: 15px; border-radius: 10px; border-left: 4px solid #667eea;">
                        <h4>🧠 Cognitive Function</h4>
                        <div style="font-size: 2rem; font-weight: bold; color: ${scores.cognitive >= 80 ? '#28a745' : scores.cognitive >= 60 ? '#ffc107' : '#dc3545'};">
                            ${scores.cognitive}%
                        </div>
                        <small>Memory & Attention</small>
                    </div>
                    
                    <div style="background: #f8f9fa; padding: 15px; border-radius: 10px; border-left: 4px solid #f093fb;">
                        <h4>🗣️ Speech & Language</h4>
                        <div style="font-size: 2rem; font-weight: bold; color: ${scores.speech >= 80 ? '#28a745' : scores.speech >= 60 ? '#ffc107' : '#dc3545'};">
                            ${scores.speech}%
                        </div>
                        <small>Communication Skills</small>
                    </div>
                    
                    <div style="background: #f8f9fa; padding: 15px; border-radius: 10px; border-left: 4px solid #ff6b6b;">
                        <h4>🧩 Puzzle Solving</h4>
                        <div style="font-size: 2rem; font-weight: bold; color: ${scores.puzzle >= 80 ? '#28a745' : scores.puzzle >= 60 ? '#ffc107' : '#dc3545'};">
                            ${scores.puzzle}%
                        </div>
                        <small>Visual & Pattern Recognition</small>
                    </div>
                    
                    <div style="background: #f8f9fa; padding: 15px; border-radius: 10px; border-left: 4px solid #764ba2;">
                        <h4>😊 Behavior & Mood</h4>
                        <div style="font-size: 2rem; font-weight: bold; color: ${scores.behavior >= 80 ? '#28a745' : scores.behavior >= 60 ? '#ffc107' : '#dc3545'};">
                            ${scores.behavior}%
                        </div>
                        <small>Reaction & Emotional State</small>
                    </div>
                </div>
                
                <div style="background: #fff; padding: 16px; border-radius: 12px; border-left: 4px solid #20c997; margin: 10px 0;">
                    <h4 style="margin: 0 0 8px 0;">Risk Score</h4>
                    <div style="display:flex; align-items:center; gap:12px;">
                        <div style="flex:1; height: 10px; background:#f1f5f9; border-radius: 6px; overflow:hidden;">
                            <div style="height:100%; width:${(data.risk_score ?? 0)}%; background:${(data.risk_score ?? 0) > 70 ? '#dc3545' : (data.risk_score ?? 0) > 40 ? '#ffc107' : '#28a745'};"></div>
                        </div>
                        <div style="font-weight:600; color:#334155;">${Math.round(data.risk_score ?? 0)}%</div>
                    </div>
                </div>

                <div style="background: linear-gradient(135deg, #667eea, #764ba2); color: white; padding: 20px; border-radius: 15px; margin: 20px 0;">
                    <h3>Overall Score: ${overallScore}%</h3>
                    <p style="margin: 10px 0;">${getOverallAssessment(overallScore)}</p>
                </div>
                <div style="background: ${isHealthy ? '#e6fffa' : '#fff5f5'}; padding: 14px 16px; border-radius: 8px; border: 1px solid ${isHealthy ? '#b2f5ea' : '#fed7d7'}; color: ${isHealthy ? '#065f46' : '#991b1b'};">
                    <strong>Status:</strong> ${conclusionMsg}
                </div>
                
                <div style="background: #fff; padding: 20px; border-radius: 10px; margin: 20px 0; text-align: left;">
                    <h4>📋 Detailed Analysis:</h4>
                    ${analysis}
                </div>
                
                <div style="background: #e8f5e8; padding: 15px; border-radius: 10px; margin: 20px 0;">
                    <strong>💡 Recommendation:</strong> ${data.recommendation || getRecommendation(overallScore)}
                </div>
            </div>
        `;
        
        fetch(`${API_BASE_URL}/api/save_session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scores: scores, risk_score: data.risk_score || overallScore })
        }).catch(() => {});
    }).catch(err => {
        console.error('Report generation failed, using fallback:', err);
        const isHealthy = overallScore >= 70;
        const conclusionMsg = isHealthy ? 'Safe / Healthy' : 'At Risk / Consult a doctor';
        document.getElementById('riskDisplay').innerHTML = `
            <div style="text-align: center; padding: 20px;">
                <h3 style="color: #667eea; margin-bottom: 20px;">📊 Your Assessment Results</h3>
                <div style="background: linear-gradient(135deg, #667eea, #764ba2); color: white; padding: 20px; border-radius: 15px; margin: 20px 0;">
                    <h3>Overall Score: ${overallScore}%</h3>
                    <p style="margin: 10px 0;">${getOverallAssessment(overallScore)}</p>
                </div>
                <div style="background: ${isHealthy ? '#e6fffa' : '#fff5f5'}; padding: 14px 16px; border-radius: 8px; border: 1px solid ${isHealthy ? '#b2f5ea' : '#fed7d7'}; color: ${isHealthy ? '#065f46' : '#991b1b'};">
                    <strong>Status:</strong> ${conclusionMsg}
                </div>
                <div style="background: #fff; padding: 20px; border-radius: 10px; margin: 20px 0; text-align: left;">
                    <h4>📋 Detailed Analysis:</h4>
                    ${analysis}
                </div>
                <div style="background: #e8f5e8; padding: 15px; border-radius: 10px; margin: 20px 0;">
                    <strong>💡 Recommendation:</strong> ${getRecommendation(overallScore)}
                </div>
            </div>
        `;
        // Save session even if report API failed
        fetch(`${API_BASE_URL}/api/save_session`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scores: scores, risk_score: overallScore })
        }).catch(() => {});
    });
}

function generateDetailedAnalysis() {
    let analysis = [];
    
    // Cognitive analysis
    if (scores.cognitive >= 90) {
        analysis.push('✅ <strong>Cognitive:</strong> Excellent memory and attention span');
    } else if (scores.cognitive >= 80) {
        analysis.push('✅ <strong>Cognitive:</strong> Good cognitive function');
    } else if (scores.cognitive >= 70) {
        analysis.push('⚠️ <strong>Cognitive:</strong> Average performance, room for improvement');
    } else if (scores.cognitive >= 60) {
        analysis.push('⚠️ <strong>Cognitive:</strong> Below average, consider cognitive exercises');
    } else {
        analysis.push('❌ <strong>Cognitive:</strong> Significant concerns, consult healthcare provider');
    }
    
    // Speech analysis
    if (scores.speech >= 90) {
        analysis.push('✅ <strong>Speech:</strong> Excellent communication and vocabulary');
    } else if (scores.speech >= 80) {
        analysis.push('✅ <strong>Speech:</strong> Good language skills');
    } else if (scores.speech >= 70) {
        analysis.push('⚠️ <strong>Speech:</strong> Average communication ability');
    } else if (scores.speech >= 60) {
        analysis.push('⚠️ <strong>Speech:</strong> Some difficulty with expression');
    } else {
        analysis.push('❌ <strong>Speech:</strong> Significant communication challenges');
    }
    
    // Puzzle analysis
    if (scores.puzzle >= 90) {
        analysis.push('✅ <strong>Puzzle Solving:</strong> Excellent visual and pattern recognition');
    } else if (scores.puzzle >= 80) {
        analysis.push('✅ <strong>Puzzle Solving:</strong> Good problem-solving skills');
    } else if (scores.puzzle >= 70) {
        analysis.push('⚠️ <strong>Puzzle Solving:</strong> Average visual processing');
    } else if (scores.puzzle >= 60) {
        analysis.push('⚠️ <strong>Puzzle Solving:</strong> Some difficulty with pattern recognition');
    } else {
        analysis.push('❌ <strong>Puzzle Solving:</strong> Significant challenges with visual tasks');
    }
    
    // Behavior analysis
    if (scores.behavior >= 90) {
        analysis.push('✅ <strong>Behavior:</strong> Excellent reaction time and positive mood');
    } else if (scores.behavior >= 80) {
        analysis.push('✅ <strong>Behavior:</strong> Good behavioral indicators');
    } else if (scores.behavior >= 70) {
        analysis.push('⚠️ <strong>Behavior:</strong> Average behavioral performance');
    } else if (scores.behavior >= 60) {
        analysis.push('⚠️ <strong>Behavior:</strong> Some concerns with reaction or mood');
    } else {
        analysis.push('❌ <strong>Behavior:</strong> Significant behavioral concerns');
    }
    
    return analysis.join('<br><br>');
}

// Setup cute animal puzzle
function setupPuzzle() {
    const animals = ['🐱', '🐶', '🐰', '🐸', '🐨', '🐼', '🦊', '🐯', '🐻'];
    const grid = document.getElementById('puzzleGrid');
    const scoreElement = document.getElementById('puzzleScore');
    
    if (!grid) return;
    
    // Reset puzzle state
    puzzleScore = 0;
    puzzleAnimals = [];
    puzzleOrder = [];
    
    // Shuffle animals and select 3 unique random ones
    const shuffled = [...animals].sort(() => 0.5 - Math.random());
    puzzleAnimals = shuffled.slice(0, 3);
    puzzleOrder = [...puzzleAnimals]; // Keep original order for user to find
    
    // Clear grid
    grid.innerHTML = '';
    
    // Create 3x3 grid with animals and distractors
    const allItems = [...puzzleAnimals, '🌿', '⭐', '🍃', '🌟', '🌺', '🌼'];
    const shuffledItems = allItems.sort(() => 0.5 - Math.random());
    
    shuffledItems.forEach((item, index) => {
        const cell = document.createElement('div');
        cell.className = 'puzzle-cell';
        cell.innerHTML = item;
        cell.dataset.item = item;
        cell.dataset.index = index;
        cell.style.cssText = `
            width: 80px;
            height: 80px;
            border: 2px solid #e2e8f0;
            border-radius: 8px;
            display: flex;
            align-items: center;
            justify-content: center;
            font-size: 2rem;
            cursor: pointer;
            background: #f8f9fc;
            transition: all 0.3s ease;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
        `;
        
        cell.onclick = () => handlePuzzleClick(cell, item);
        grid.appendChild(cell);
    });
    
    if (scoreElement) {
        scoreElement.innerHTML = `
            <p style="color: #6b73ff; font-weight: 600; margin-bottom: 8px;">Find these animals in order: ${puzzleOrder.join(' → ')}</p>
            <p style="color: #4a5568;">Score: ${puzzleScore}/${puzzleAnimals.length}</p>
        `;
    }
}

function handlePuzzleClick(cell, item) {
    // Check if cell is already selected
    if (cell.style.background === 'rgb(40, 167, 69)' || cell.style.background === '#28a745') {
        return; // Already selected
    }
    
    if (puzzleAnimals.includes(item)) {
        const expectedIndex = puzzleOrder.indexOf(item);
        const currentCorrectCount = Array.from(document.querySelectorAll('.puzzle-cell')).filter(el =>
            el.style.background === 'rgb(40, 167, 69)' || el.style.background === '#28a745'
        ).length;
        
        if (expectedIndex === currentCorrectCount) {
            // Correct order
            cell.style.background = '#28a745';
            cell.style.color = 'white';
            cell.style.transform = 'scale(1.05)';
            cell.style.boxShadow = '0 4px 8px rgba(40, 167, 69, 0.3)';
            puzzleScore++;
            // Update puzzle score incrementally (percentage of correct finds)
            scores.puzzle = Math.round((puzzleScore / puzzleAnimals.length) * 100);
            
            // Check if puzzle is complete
            if (puzzleScore === puzzleAnimals.length) {
                scores.puzzle = 100;
                document.getElementById('puzzleScore').innerHTML = `
                    <p style="color: #28a745; font-weight: bold; font-size: 16px;">Perfect! All animals found in correct order!</p>
                `;
                setTimeout(() => nextStep(), 2000);
            } else {
                document.getElementById('puzzleScore').innerHTML = `
                    <p style="color: #6b73ff; font-weight: 600; margin-bottom: 8px;">Find these animals in order: ${puzzleOrder.join(' → ')}</p>
                    <p style="color: #4a5568;">Score: ${puzzleScore}/${puzzleAnimals.length} (${scores.puzzle}%)</p>
                `;
            }
        } else {
            // Wrong order
            cell.style.background = '#dc3545';
            cell.style.color = 'white';
            cell.style.transform = 'scale(0.95)';
            setTimeout(() => {
                cell.style.background = '#f8f9fc';
                cell.style.color = 'black';
                cell.style.transform = 'scale(1)';
            }, 1000);
        }
    } else {
        // Not an animal
        cell.style.background = '#ffc107';
        cell.style.transform = 'scale(0.95)';
        setTimeout(() => {
            cell.style.background = '#f8f9fc';
            cell.style.transform = 'scale(1)';
        }, 500);
    }
}

function getOverallAssessment(score) {
    if (score >= 90) return 'Outstanding cognitive health!';
    if (score >= 80) return 'Very good cognitive function';
    if (score >= 70) return 'Good overall performance';
    if (score >= 60) return 'Average performance with some areas for improvement';
    if (score >= 50) return 'Below average, consider lifestyle changes';
    return 'Significant concerns - please consult a healthcare provider';
}

function getRecommendation(score) {
    const cognitive = scores.cognitive;
    const speech = scores.speech;
    const puzzle = scores.puzzle;
    const behavior = scores.behavior;
    
    let recommendations = [];
    let needsDoctor = false;
    
    // Determine if doctor consultation is needed based on individual scores
    const criticalScores = [cognitive, speech, puzzle, behavior].filter(s => s < 50);
    const lowScores = [cognitive, speech, puzzle, behavior].filter(s => s < 70);
    
    if (criticalScores.length >= 2 || score < 50) {
        needsDoctor = true;
    } else if (lowScores.length >= 3 || score < 70) {
        needsDoctor = true;
    }
    
    // Cognitive recommendations
    if (cognitive >= 90) {
        recommendations.push('Excellent cognitive function! Continue memory exercises and mental challenges.');
    } else if (cognitive >= 80) {
        recommendations.push('Good cognitive function. Try crossword puzzles, reading, or learning new skills.');
    } else if (cognitive >= 70) {
        recommendations.push('Average cognitive performance. Consider memory training apps and brain games.');
    } else if (cognitive >= 60) {
        recommendations.push('Below average memory. Try daily memory exercises and consider professional evaluation.');
    } else {
        recommendations.push('Significant cognitive concerns detected.');
        needsDoctor = true;
    }
    
    // Speech recommendations
    if (speech >= 90) {
        recommendations.push('Excellent communication skills! Keep engaging in conversations.');
    } else if (speech >= 80) {
        recommendations.push('Good language skills. Try reading aloud or joining discussion groups.');
    } else if (speech >= 70) {
        recommendations.push('Average communication. Practice speaking exercises and vocabulary building.');
    } else if (speech >= 60) {
        recommendations.push('Some speech difficulties. Consider speech therapy or language exercises.');
    } else {
        recommendations.push('Significant communication challenges detected.');
        needsDoctor = true;
    }
    
    // Puzzle recommendations
    if (puzzle >= 90) {
        recommendations.push('Excellent visual processing! Continue puzzle games and pattern recognition activities.');
    } else if (puzzle >= 80) {
        recommendations.push('Good problem-solving skills. Try jigsaw puzzles or visual memory games.');
    } else if (puzzle >= 70) {
        recommendations.push('Average visual processing. Practice with matching games and visual puzzles.');
    } else if (puzzle >= 60) {
        recommendations.push('Some difficulty with visual tasks. Try simple pattern recognition exercises.');
    } else {
        recommendations.push('Significant visual processing challenges detected.');
        needsDoctor = true;
    }
    
    // Behavior recommendations
    if (behavior >= 90) {
        recommendations.push('Excellent reaction time and mood! Keep up the positive lifestyle habits.');
    } else if (behavior >= 80) {
        recommendations.push('Good behavioral indicators. Continue regular exercise and stress management.');
    } else if (behavior >= 70) {
        recommendations.push('Average behavioral performance. Try relaxation techniques and regular exercise.');
    } else if (behavior >= 60) {
        recommendations.push('Some concerns with reaction or mood. Consider stress management and mood tracking.');
    } else {
        recommendations.push('Significant behavioral concerns detected.');
        needsDoctor = true;
    }
    
    // Overall recommendation based on score ranges
    if (score >= 90) {
        recommendations.push('Overall: Outstanding brain health! Continue current lifestyle and regular monitoring.');
    } else if (score >= 80) {
        recommendations.push('Overall: Very good cognitive function. Maintain healthy habits and regular assessments.');
    } else if (score >= 70) {
        recommendations.push('Overall: Good performance with room for improvement. Focus on cognitive exercises.');
    } else if (score >= 60) {
        recommendations.push('Overall: Average performance. Consider lifestyle changes and professional guidance.');
    } else if (score >= 50) {
        recommendations.push('Overall: Below average performance. Schedule consultation with healthcare provider.');
        needsDoctor = true;
    } else {
        recommendations.push('Overall: Significant concerns detected. Immediate consultation with healthcare provider recommended.');
        needsDoctor = true;
    }
    
    // Add doctor recommendation if needed
    if (needsDoctor) {
        recommendations.push('⚠️ <strong>Medical Consultation Recommended:</strong> Based on your assessment results, we recommend consulting with a healthcare provider for further evaluation and guidance.');
    } else {
        recommendations.push('✅ <strong>You are safe to continue:</strong> Your assessment results indicate good cognitive health. Continue regular monitoring and healthy lifestyle habits.');
    }
    
    return recommendations.join('<br><br>');
}