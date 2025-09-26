// Get user ID from window object or redirect to login
let userId = window.CURRENT_USER_ID;
if (!userId) {
    window.location.href = '/login';
}
let currentStep = 0;
let scores = { cognitive: 0, speech: 0, behavior: 0 };
let baseline = {};
let recognition;
let reactionStart;

// Steps: 0=digitspan, 1=speech, 2=behavior (reaction time + mood)
const steps = [
    { title: 'Cognitive Test: Repeat the digits 1-2-3-4-5', content: '<p>Enter the digits you heard: 1-2-3-4-5</p><input id="digitInput" type="text" placeholder="Enter digits"><button onclick="checkDigits()">Submit</button>' },
    { title: 'Speech Test: Describe your day', content: 'Speak for 30 seconds about your daily routine.<br><div id="transcript"></div>' },
    { title: 'Behavior Test: Reaction & Mood', content: 'Click the button when it turns green.<br><button id="reactionBtn" style="background:grey">Wait...</button><br><br>Today\'s mood: <span id="moodValue">Neutral</span><br><input type="range" id="moodSlider" min="1" max="5" value="3">' }
];

// Multilingual prompt (English, Hindi)
const prompts = {
    en: { welcome: 'Welcome to DementiaGuard', digits: 'Listen and repeat the digits', speech: 'Describe your daily routine', behavior: 'Click when the button turns green' },
    hi: { welcome: 'डिमेंशियागार्ड में आपका स्वागत है', digits: 'सुनें और अंकों को दोहराएं', speech: 'अपनी दैनिक दिनचर्या का वर्णन करें', behavior: 'बटन हरा होने पर क्लिक करें' }
};
let lang = navigator.language.includes('hi') ? 'hi' : 'en';

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    const startBtn = document.getElementById('startBtn');
    const onboarding = document.getElementById('onboarding');
    const assessment = document.getElementById('assessment');
    if (!startBtn || !onboarding || !assessment) {
        console.error('Missing DOM elements:', { startBtn, onboarding, assessment });
        return;
    }
    speak(prompts[lang].welcome);
    startBtn.onclick = startAssessment;
    document.getElementById('nextBtn').onclick = nextStep;
    document.getElementById('recordBtn').onclick = toggleSpeech;
    document.getElementById('submitBehavior').onclick = submitBehavior;
    document.getElementById('newSession').onclick = () => location.reload();
    document.getElementById('moodSlider').oninput = updateMood;
    fetchBaseline();
});

// Speak prompt
function speak(text) {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = lang;
    speechSynthesis.speak(utterance);
}

// Fetch baseline
function fetchBaseline() {
    if (!userId) return;
    fetch(`/api/get_sessions/${userId}`)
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

// Start assessment
function startAssessment() {
    console.log('Starting assessment...');
    const onboarding = document.getElementById('onboarding');
    const assessment = document.getElementById('assessment');
    if (!onboarding || !assessment) {
        console.error('Onboarding or assessment section not found');
        return;
    }
    onboarding.classList.remove('active');
    assessment.classList.add('active');
    loadStep(0);
}

// Load step
function loadStep(step) {
    currentStep = step;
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
        progress.style.width = `${(step + 1) * 33}%`;
        recordBtn.style.display = step === 1 ? 'inline' : 'none';
        speak(prompts[lang][step === 0 ? 'digits' : step === 1 ? 'speech' : 'behavior']);
        if (step === 2) startReactionTest();
    }, 100);
}

// Check digit span
function checkDigits() {
    const input = document.getElementById('digitInput').value;
    const correct = '12345';
    scores.cognitive = input === correct ? Math.floor(Math.random() * 10) + 70 : Math.floor(Math.random() * 10) + 10;
    nextStep();
}

// Speech recognition
function toggleSpeech() {
    if (!recognition) {
        recognition = new (window.SpeechRecognition || window.webkitSpeechRecognition)();
        recognition.lang = 'en-US';
        recognition.maxAlternatives = 1;
        recognition.continuous = false;
        recognition.onresult = (event) => {
            const transcript = event.results[0][0].transcript;
            document.getElementById('transcript').innerText = transcript;
            scores.speech = calculateSpeechScore(transcript);
            recognition.stop();
            document.getElementById('recordBtn').innerText = 'Record Speech';
        };
        recognition.start();
        document.getElementById('recordBtn').innerText = 'Stop Recording';
    } else {
        recognition.stop();
        recognition = null;
    }
}

// Speech scoring (lexical diversity)
function calculateSpeechScore(transcript) {
    const words = transcript.toLowerCase().split(/\s+/).filter(w => w);
    const uniqueWords = new Set(words).size;
    const diversity = uniqueWords / words.length * 100;
    return Math.min(diversity, 80);
}

// Reaction test
function startReactionTest() {
    const btn = document.getElementById('reactionBtn');
    if (!btn) {
        console.error('Reaction button not found');
        return;
    }
    setTimeout(() => {
        btn.style.background = 'green';
        reactionStart = Date.now();
        btn.onclick = () => {
            const reactionTime = Date.now() - reactionStart;
            scores.behavior = reactionTime < 500 ? 80 : 20;
        };
    }, Math.random() * 2000 + 1000);
}

// Mood slider
function updateMood() {
    const val = document.getElementById('moodSlider').value;
    const labels = ['Very Low', 'Low', 'Neutral', 'Good', 'Very Good'];
    document.getElementById('moodValue').innerText = labels[val - 1];
    scores.behavior = (scores.behavior + val * 20) / 2;
}

// Next step
function nextStep() {
    if (currentStep < 2) loadStep(currentStep + 1);
    else {
        document.getElementById('assessment').classList.remove('active');
        document.getElementById('behavior').classList.add('active');
    }
}

// Submit behavior & generate report
function submitBehavior() {
    document.getElementById('behavior').classList.remove('active');
    document.getElementById('report').classList.add('active');
    fetch('/api/generate_report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ current_scores: scores })
    }).then(res => res.json()).then(data => {
        document.getElementById('riskDisplay').innerHTML = `
            Risk Score: ${data.risk_score.toFixed(1)}/100<br>
            Recommendation: ${data.recommendation}<br>
            Cognitive: ${scores.cognitive}, Speech: ${scores.speech}, Behavior: ${scores.behavior}
        `;
        fetch('/api/save_session', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ scores: scores, risk_score: data.risk_score })
        });
    });
}