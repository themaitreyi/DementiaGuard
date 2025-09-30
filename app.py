from flask import Flask, request, jsonify, render_template, redirect, url_for, session, flash, Response
from flask_cors import CORS
import sqlite3
import json
from datetime import datetime
from werkzeug.security import generate_password_hash, check_password_hash
from functools import wraps
import os
from dotenv import load_dotenv
import logging
import google.generativeai as genai
import traceback


# Load environment variables
dotenv_path = os.path.join(os.path.dirname(__file__), '.env')
load_dotenv(dotenv_path=dotenv_path)# load .env
api_key = os.getenv("GEMINI_API_KEY")
api_base_url = os.getenv("API_BASE_URL", "")


# Configure Gemini client
if api_key:
    genai.configure(api_key=api_key)

def build_model():
    """Create a GenerativeModel with stable generation config and relaxed safety to reduce false blocks."""
    generation_config = {
        'temperature': 0.7,
        'top_p': 0.9,
        'top_k': 40,
        'max_output_tokens': 1024,
    }
    # Relax safety to avoid over-blocking safe health info. Keep defaults if lib rejects these values.
    safety_settings = [
        {"category": "HARM_CATEGORY_HATE_SPEECH", "threshold": "BLOCK_NONE"},
        {"category": "HARM_CATEGORY_HARASSMENT", "threshold": "BLOCK_NONE"},
        {"category": "HARM_CATEGORY_SEXUAL_CONTENT", "threshold": "BLOCK_NONE"},
        {"category": "HARM_CATEGORY_DANGEROUS_CONTENT", "threshold": "BLOCK_NONE"},
    ]
    try:
        return genai.GenerativeModel("gemini-1.5-flash", generation_config=generation_config, safety_settings=safety_settings)
    except Exception:
        # Fallback to model without explicit settings if version mismatch
        return genai.GenerativeModel("gemini-1.5-flash")

app = Flask(__name__)
app.secret_key = 'your_secret_key_here'
CORS(app)


# Cache-busting for static assets
_asset_version = os.getenv('ASSET_VERSION', str(int(datetime.now().timestamp())))

@app.context_processor
def inject_asset_version():
    return { 'asset_version': _asset_version }

# Basic logging
logging.basicConfig(level=logging.INFO, format='[%(asctime)s] %(levelname)s in %(module)s: %(message)s')


# ----------------- DB INIT -----------------
def init_db():
    def create_tables(conn):
        c = conn.cursor()
        c.execute('''CREATE TABLE IF NOT EXISTS users 
                 (id INTEGER PRIMARY KEY AUTOINCREMENT, username TEXT UNIQUE, email TEXT UNIQUE, password_hash TEXT)''')
        c.execute('''CREATE TABLE IF NOT EXISTS sessions_data 
                 (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER, scores JSON, timestamp TEXT, risk_score REAL)''')
        c.execute('''CREATE TABLE IF NOT EXISTS medical_history 
                 (user_id INTEGER PRIMARY KEY, age INTEGER, previous_diagnoses TEXT, medications TEXT, last_updated TEXT)''')
        conn.commit()

    db_path = 'database.db'
    try:
        conn = sqlite3.connect(db_path)
        create_tables(conn)
        conn.close()
    except sqlite3.DatabaseError:
        # Backup malformed DB and recreate fresh DB
        if os.path.exists(db_path):
            ts = datetime.now().strftime('%Y%m%d_%H%M%S')
            backup_path = f"{db_path}.malformed_backup_{ts}"
            try:
                os.replace(db_path, backup_path)
            except OSError:
                pass
        conn = sqlite3.connect(db_path)
        create_tables(conn)
        conn.close()

    



init_db()


# ----------------- AUTH DECORATOR -----------------
def login_required(f):
    @wraps(f)
    def wrap(*args, **kwargs):
        if 'user_id' not in session:
            flash('Please log in first.')
            return redirect(url_for('login'))
        return f(*args, **kwargs)
    return wrap


# ----------------- ROUTES -----------------
@app.route('/')
def index():
    if 'user_id' in session:
        return redirect(url_for('dashboard'))
    return render_template('index.html')


@app.route('/login', methods=['GET', 'POST'])
def login():
    if 'user_id' in session:
        return redirect(url_for('dashboard'))
    if request.method == 'POST':
        username_or_email = request.form['username_email']
        password = request.form['password']
        conn = sqlite3.connect('database.db')
        c = conn.cursor()
        c.execute("SELECT id, password_hash FROM users WHERE username=? OR email=?", (username_or_email, username_or_email))
        row = c.fetchone()
        conn.close()
        if row and check_password_hash(row[1], password):
            session['user_id'] = row[0]
            flash('Logged in successfully!')
            return redirect(url_for('dashboard'))
        flash('Invalid credentials.')
    return render_template('login.html')


@app.route('/signup', methods=['GET', 'POST'])
def signup():
    if 'user_id' in session:
        return redirect(url_for('dashboard'))
    if request.method == 'POST':
        username = request.form['username']
        email = request.form['email']
        password = request.form['password']
        confirm_password = request.form['confirm_password']
        if password != confirm_password:
            flash('Passwords do not match.')
            return render_template('signup.html')
        try:
            password_hash = generate_password_hash(password)
            conn = sqlite3.connect('database.db')
            c = conn.cursor()
            c.execute("INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)",
                      (username, email, password_hash))
            conn.commit()
            user_id = c.lastrowid
            conn.close()
            session['user_id'] = user_id
            flash('Account created! Welcome.')
            return redirect(url_for('dashboard'))
        except sqlite3.IntegrityError:
            flash('Username or email already exists.')
    return render_template('signup.html')


@app.route('/logout')
def logout():
    session.pop('user_id', None)
    flash('Logged out.')
    return redirect(url_for('login'))


@app.route('/dashboard')
@login_required
def dashboard():
    return render_template('dashboard.html', user_id=session.get('user_id'))


@app.route('/assessment')
@login_required
def assessment():
    return render_template('assessment.html', user_id=session.get('user_id'))


@app.route('/ai')
@login_required
def ai_page():
    return render_template('ai.html')


# ----------------- FRONTEND CONFIG (expose env to JS) -----------------
@app.route('/config.js')
def config_js():
    # Provide API base URL to frontend JavaScript
    js = f"window.APP_CONFIG = {{ API_BASE_URL: '{api_base_url}' }};"
    return Response(js, mimetype='application/javascript')


@app.route('/api/current_user')
def current_user():
    if 'user_id' in session:
        return jsonify({'user_id': session['user_id']})
    return jsonify({'error': 'Not logged in'}), 401


@app.route('/api/save_session', methods=['POST'])
@login_required
def save_session():
    data = request.json
    user_id = session['user_id']
    conn = sqlite3.connect('database.db')
    c = conn.cursor()
    c.execute("INSERT INTO sessions_data (user_id, scores, timestamp, risk_score) VALUES (?, ?, ?, ?)",
              (user_id, json.dumps(data['scores']), datetime.now().isoformat(), data['risk_score']))
    conn.commit()
    conn.close()
    return jsonify({'status': 'saved'})


@app.route('/api/get_sessions/<int:user_id>')
def get_sessions(user_id):
    if 'user_id' not in session or session['user_id'] != user_id:
        return jsonify({'error': 'Unauthorized'}), 401
    conn = sqlite3.connect('database.db')
    c = conn.cursor()
    c.execute("SELECT scores, timestamp, risk_score FROM sessions_data WHERE user_id=? ORDER BY timestamp DESC", (user_id,))
    rows = c.fetchall()
    conn.close()
    records = []
    for row in rows:
        scores = json.loads(row[0]) if row and row[0] else {}
        records.append({
            'timestamp': row[1],
            'risk_score': row[2],
            'cognitive': scores.get('cognitive', 0),
            'speech': scores.get('speech', 0),
            'behavior': scores.get('behavior', 0),
            'puzzle': scores.get('puzzle', 0)
        })
    return jsonify({'records': records})


@app.route('/api/generate_report', methods=['POST'])
@login_required
def generate_report():
    data = request.json
    user_id = session['user_id']
    conn = sqlite3.connect('database.db')
    c = conn.cursor()
    c.execute("SELECT scores FROM sessions_data WHERE user_id= ?", (user_id,))
    rows = c.fetchall()
    conn.close()
    # Build baseline averages from prior sessions (include puzzle if available)
    baseline = {'cognitive': 0.0, 'speech': 0.0, 'behavior': 0.0, 'puzzle': 0.0}
    baseline_count = len(rows)
    if baseline_count:
        for row in rows:
            s = json.loads(row[0])
            baseline['cognitive'] += s.get('cognitive', 0)
            baseline['speech'] += s.get('speech', 0)
            baseline['behavior'] += s.get('behavior', 0)
            baseline['puzzle'] += s.get('puzzle', 0)
        for k in baseline.keys():
            baseline[k] = baseline[k] / baseline_count

    current = data['current_scores']
    # Ensure puzzle exists in current for consistency
    current.setdefault('puzzle', 0)

    # Calculate fair risk
    keys = ['cognitive', 'speech', 'behavior', 'puzzle']
    overall_current = sum(current.get(k, 0) for k in keys) / len(keys)

    deviations = {}
    # If we have very few sessions (< 3), baseline is unreliable. Use non-baseline risk.
    if baseline_count < 3:
        # Risk is inverse of current overall performance
        risk_score = max(0.0, 100.0 - overall_current)
        # Populate deviations as simple distance from 100 for transparency
        for k in keys:
            deviations[k] = max(0.0, 100.0 - float(current.get(k, 0)))
    else:
        # With baseline: compute per-domain drop from baseline (no division by small numbers)
        drops = []
        for k in keys:
            b = float(baseline.get(k, 0.0))
            cur = float(current.get(k, 0.0))
            if b <= 0.0:
                # No baseline for this key; approximate deviation as distance from 100
                dev = max(0.0, 100.0 - cur)
            else:
                dev = max(0.0, b - cur)  # how much lower than baseline
            deviations[k] = dev
            drops.append(dev)
        # Average drop across domains as risk (bounded 0..100)
        risk_score = min(100.0, max(0.0, sum(drops) / len(drops)))

    return jsonify({
        'risk_score': round(risk_score, 1),
        'deviations': deviations,
        'recommendation': 'Refer to doctor' if risk_score > 70 else 'Monitor'
    })


@app.route('/api/save_medical_history', methods=['POST'])
@login_required
def save_medical_history():
    data = request.json
    user_id = session['user_id']
    conn = sqlite3.connect('database.db')
    c = conn.cursor()
    c.execute("""INSERT OR REPLACE INTO medical_history 
                 (user_id, age, previous_diagnoses, medications, last_updated) 
                 VALUES (?, ?, ?, ?, ?)""",
              (user_id, data['age'], data['previous_diagnoses'], data['medications'], datetime.now().isoformat()))
    conn.commit()
    conn.close()
    return jsonify({'status': 'saved'})


@app.route('/api/get_medical_history/<int:user_id>')
def get_medical_history(user_id):
    if 'user_id' not in session or session['user_id'] != user_id:
        return jsonify({'error': 'Unauthorized'}), 401
    conn = sqlite3.connect('database.db')
    c = conn.cursor()
    c.execute("SELECT * FROM medical_history WHERE user_id= ?", (user_id,))
    row = c.fetchone()
    conn.close()
    if row:
        return jsonify({
            'age': row[1],
            'previous_diagnoses': row[2],
            'medications': row[3],
            'last_updated': row[4]
        })
    return jsonify({})


# ----------------- GEMINI AI CHAT -----------------
@app.route('/api/ai_chat', methods=['POST'])
@login_required
def ai_chat():
    try:
        payload = request.json or {}
        user_message = payload.get('message', '').strip()
        if not user_message:
            return jsonify({'error': 'Empty message'}), 400

        # Check if API key is available
        if not api_key:
            logging.warning('AI chat requested but GEMINI_API_KEY is not set.')
            return jsonify({'reply': 'The AI is temporarily unavailable. Please try again.'}), 503

        try:
            # Support simple context by accepting optional messages array
            messages = payload.get('messages')
            if isinstance(messages, list) and messages:
                # Build a single prompt with brief history
                history_text = []
                for m in messages[-10:]:
                    role = m.get('role', 'user')
                    content = m.get('content', '')
                    history_text.append(f"{role.title()}: {content}")
                prompt = (
                    "You are a helpful brain health assistant focused on cognitive wellness and dementia care. "
                    "Be concise, friendly, and informative.\n\n" + "\n".join(history_text) + f"\nUser: {user_message}"
                )
            else:
                prompt = (
                    "You are a helpful brain health assistant focused on cognitive wellness and dementia care. "
                    f"Be concise, friendly, and informative.\n\nUser: {user_message}"
                )

            model = build_model()
            response = model.generate_content(prompt)

            answer = getattr(response, "text", None)
            if not answer and getattr(response, 'candidates', None):
                answer = response.candidates[0].content.parts[0].text

            return jsonify({'reply': answer or "Sorry, I couldn't generate a response."})
        except Exception as ai_error:
            logging.exception('Gemini generate_content failed in /api/ai_chat')
            # Friendly error if AI fails
            return jsonify({'reply': 'The AI is temporarily unavailable. Please try again.'}), 503

    except Exception as e:
        logging.exception('Unexpected error in /api/ai_chat')
        return jsonify({'reply': 'The AI is temporarily unavailable. Please try again.'}), 500

@app.route('/api/ai_chat_stream', methods=['POST'])
@login_required
def ai_chat_stream():
    try:
        payload = request.json or {}
        user_message = (payload.get('message') or '').strip()
        messages = payload.get('messages') if isinstance(payload.get('messages'), list) else []

        if not user_message and not messages:
            return Response("", mimetype='text/plain; charset=utf-8')

        if not api_key:
            logging.warning('AI chat stream requested but GEMINI_API_KEY is not set.')
            def fallback_stream():
                yield "The AI is temporarily unavailable. Please try again."
            return Response(fallback_stream(), mimetype='text/plain; charset=utf-8')

        def generate():
            try:
                # Build prompt with brief history
                history_text = []
                for m in messages[-10:]:
                    role = m.get('role', 'user')
                    content = m.get('content', '')
                    history_text.append(f"{role.title()}: {content}")
                if user_message:
                    history_text.append(f"User: {user_message}")
                prompt = (
                    "You are a helpful brain health assistant focused on cognitive wellness and dementia care. "
                    "Be concise, friendly, and informative.\n\n" + "\n".join(history_text)
                )

                model = build_model()
                response = model.generate_content(prompt, stream=True)
                for chunk in response:
                    text = getattr(chunk, 'text', None)
                    if not text and getattr(chunk, 'candidates', None):
                        try:
                            parts = chunk.candidates[0].content.parts
                            text = ''.join(getattr(p, 'text', '') for p in parts if getattr(p, 'text', ''))
                        except Exception:
                            text = None
                    if text:
                        yield text
            except Exception:
                logging.exception('Streaming generation failed; attempting single-shot fallback')
                # Fallback to non-stream single-shot generation so user still gets a response
                try:
                    model = build_model()
                    single = model.generate_content(prompt)
                    ans = getattr(single, 'text', None)
                    if not ans and getattr(single, 'candidates', None):
                        ans = single.candidates[0].content.parts[0].text
                    yield (ans or "The AI is temporarily unavailable. Please try again.")
                except Exception:
                    logging.exception('Single-shot fallback failed in /api/ai_chat_stream')
                    yield "The AI is temporarily unavailable. Please try again."

        return Response(generate(), mimetype='text/plain; charset=utf-8')
    except Exception:
        logging.exception('Unexpected error in /api/ai_chat_stream')
        return Response("The AI is temporarily unavailable. Please try again.", mimetype='text/plain; charset=utf-8', status=500)

@app.route('/api/ai_health')
def ai_health():
    """Simple health check for Gemini connectivity (no login required)."""
    try:
        if not api_key:
            return jsonify({'ok': False, 'reason': 'no_api_key'}), 503
        model = build_model()
        test_prompt = 'Return a 1-line status: OK'
        resp = model.generate_content(test_prompt)
        text = getattr(resp, 'text', '') or 'OK'
        return jsonify({'ok': True, 'reply': text[:200]})
    except Exception as e:
        logging.exception('AI health check failed')
        return jsonify({'ok': False, 'reason': 'exception'}), 503

def get_fallback_response(message):
    """Provide fallback responses for common brain health questions"""
    message_lower = message.lower()
    
    # Greeting responses
    if any(word in message_lower for word in ['hi', 'hello', 'hey', 'good morning', 'good afternoon', 'good evening']):
        greetings = [
            "Hello there! How are you feeling today? I'm here to help with any brain health questions you might have.",
            "Hi! Welcome to DementiaGuard. How can I assist you with your cognitive wellness today?",
            "Hello! I'm your brain health companion. What would you like to know about maintaining good cognitive function?",
            "Good to see you! Are you looking for information about brain health, memory, or cognitive wellness?"
        ]
        return jsonify({'reply': greetings[hash(message) % len(greetings)]})
    
    # Memory-related responses
    elif any(word in message_lower for word in ['memory', 'forget', 'remember', 'forgetting']):
        memory_responses = [
            "Memory issues can be concerning. Try memory exercises like puzzles, reading, or learning new skills. If memory problems persist, consider consulting a healthcare provider for evaluation.",
            "Memory challenges are common as we age. Engaging in mentally stimulating activities, maintaining social connections, and getting quality sleep can help preserve memory function.",
            "If you're experiencing memory difficulties, it's important to track patterns. Keep a journal of when memory issues occur and discuss them with your healthcare provider.",
            "Memory exercises like crossword puzzles, Sudoku, or learning a new language can help strengthen cognitive function. Regular physical exercise also benefits memory."
        ]
        return jsonify({'reply': memory_responses[hash(message) % len(memory_responses)]})
    
    # Dementia-related responses
    elif any(word in message_lower for word in ['dementia', 'alzheimer', 'cognitive decline']):
        dementia_responses = [
            "Dementia is a general term for memory loss and cognitive decline. Early detection is important. Regular cognitive assessments, healthy lifestyle, and medical consultation can help manage symptoms.",
            "Alzheimer's disease is the most common form of dementia. While there's no cure, early diagnosis allows for better treatment planning and lifestyle modifications.",
            "Dementia affects memory, thinking, and social abilities. Risk factors include age, genetics, and lifestyle. Regular exercise, healthy diet, and mental stimulation may help reduce risk.",
            "If you're concerned about dementia, it's important to consult with a healthcare provider. Early intervention and proper management can significantly improve quality of life."
        ]
        return jsonify({'reply': dementia_responses[hash(message) % len(dementia_responses)]})
    
    # Exercise-related responses
    elif any(word in message_lower for word in ['exercise', 'activity', 'physical', 'workout', 'fitness']):
        exercise_responses = [
            "Physical exercise is excellent for brain health! Regular aerobic exercise, strength training, and activities like walking can improve cognitive function and reduce dementia risk.",
            "Exercise increases blood flow to the brain and promotes the growth of new brain cells. Aim for at least 150 minutes of moderate exercise per week.",
            "Both cardiovascular and strength training exercises benefit brain health. Activities like dancing, swimming, or even gardening can be great for cognitive function.",
            "Regular physical activity can improve memory, attention, and processing speed. Even a 30-minute walk daily can make a significant difference in brain health."
        ]
        return jsonify({'reply': exercise_responses[hash(message) % len(exercise_responses)]})
    
    # Diet-related responses
    elif any(word in message_lower for word in ['diet', 'food', 'nutrition', 'eat', 'eating']):
        diet_responses = [
            "A brain-healthy diet includes fruits, vegetables, whole grains, lean proteins, and healthy fats. The Mediterranean diet is particularly beneficial for cognitive health.",
            "Foods rich in omega-3 fatty acids, antioxidants, and B vitamins support brain function. Include fish, nuts, berries, and leafy greens in your diet.",
            "The MIND diet combines Mediterranean and DASH diets, specifically designed to reduce dementia risk. It emphasizes vegetables, berries, nuts, and whole grains.",
            "Limit processed foods, sugar, and saturated fats. Instead, focus on whole foods that provide essential nutrients for optimal brain function."
        ]
        return jsonify({'reply': diet_responses[hash(message) % len(diet_responses)]})
    
    # Sleep-related responses
    elif any(word in message_lower for word in ['sleep', 'rest', 'tired', 'insomnia', 'sleeping']):
        sleep_responses = [
            "Quality sleep is crucial for brain health. Aim for 7-9 hours per night. Good sleep helps with memory consolidation and cognitive function.",
            "During sleep, your brain processes and consolidates memories. Poor sleep can impair attention, memory, and decision-making abilities.",
            "Establish a regular sleep schedule, create a comfortable sleep environment, and avoid screens before bedtime to improve sleep quality.",
            "Sleep disorders like sleep apnea can affect brain function. If you're having persistent sleep problems, consider consulting a healthcare provider."
        ]
        return jsonify({'reply': sleep_responses[hash(message) % len(sleep_responses)]})
    
    # Stress-related responses
    elif any(word in message_lower for word in ['stress', 'anxiety', 'worry', 'stressed', 'pressure']):
        stress_responses = [
            "Chronic stress can affect brain health. Try relaxation techniques like meditation, deep breathing, or yoga. Managing stress is important for cognitive wellness.",
            "Stress hormones can impact memory and cognitive function. Regular exercise, mindfulness practices, and social support can help manage stress effectively.",
            "High stress levels may increase the risk of cognitive decline. Consider stress management techniques like progressive muscle relaxation or guided imagery.",
            "If stress is significantly impacting your daily life, it's important to seek professional help. Mental health professionals can provide effective coping strategies."
        ]
        return jsonify({'reply': stress_responses[hash(message) % len(stress_responses)]})
    
    # Assessment-related responses
    elif any(word in message_lower for word in ['assessment', 'test', 'evaluation', 'check', 'screening']):
        assessment_responses = [
            "Regular cognitive assessments help track brain health over time. Our assessment includes memory, speech, visual processing, and reaction time tests.",
            "Cognitive assessments can detect early changes in brain function. They're particularly important for monitoring cognitive health as we age.",
            "Our comprehensive assessment evaluates multiple cognitive domains to provide a complete picture of your brain health status.",
            "Early detection of cognitive changes allows for timely intervention and better outcomes. Regular assessments are key to maintaining cognitive wellness."
        ]
        return jsonify({'reply': assessment_responses[hash(message) % len(assessment_responses)]})
    
    # General brain health responses
    elif any(word in message_lower for word in ['brain', 'cognitive', 'mental', 'mind', 'intelligence']):
        brain_responses = [
            "Brain health is influenced by many factors including diet, exercise, sleep, social connections, and mental stimulation. A holistic approach works best.",
            "Your brain is like a muscle that benefits from regular exercise. Challenge it with new activities, learn new skills, and stay socially engaged.",
            "Cognitive reserve helps protect against age-related decline. Building this reserve through lifelong learning and mental challenges is important.",
            "Brain health is closely linked to overall health. Managing chronic conditions like diabetes and hypertension also protects cognitive function."
        ]
        return jsonify({'reply': brain_responses[hash(message) % len(brain_responses)]})
    
    # Default response
    else:
        default_responses = [
            "I'm here to help with brain health questions! Ask me about memory, dementia prevention, cognitive exercises, diet, sleep, or any other brain health topics.",
            "That's an interesting question! I specialize in brain health and cognitive wellness. Feel free to ask about memory, exercise, nutrition, or any concerns you have.",
            "I'd be happy to help! Whether you're curious about maintaining brain health, preventing cognitive decline, or have specific concerns, I'm here to provide information and guidance.",
            "Great question! I'm your brain health assistant, so feel free to ask about anything related to cognitive wellness, memory, or brain health maintenance."
        ]
        return jsonify({'reply': default_responses[hash(message) % len(default_responses)]})

def get_fallback_response_text(message: str) -> str:
    """Return the same fallback content as text (for streaming or plain usage)."""
    message_lower = (message or '').lower()
    def pick(arr):
        return arr[hash(message) % len(arr)]
    if any(word in message_lower for word in ['hi', 'hello', 'hey', 'good morning', 'good afternoon', 'good evening']):
        return pick([
            "Hello there! How are you feeling today? I'm here to help with any brain health questions you might have.",
            "Hi! Welcome to DementiaGuard. How can I assist you with your cognitive wellness today?",
            "Hello! I'm your brain health companion. What would you like to know about maintaining good cognitive function?",
            "Good to see you! Are you looking for information about brain health, memory, or cognitive wellness?",
        ])
    if any(word in message_lower for word in ['memory', 'forget', 'remember', 'forgetting']):
        return pick([
            "Memory issues can be concerning. Try memory exercises like puzzles, reading, or learning new skills. If problems persist, consult a healthcare provider.",
            "Engage in mentally stimulating activities, maintain social connections, and get quality sleep to support memory.",
            "Track when memory issues occur and discuss patterns with your healthcare provider for better evaluation.",
            "Crossword puzzles, Sudoku, or learning new skills can strengthen cognitive function; regular physical exercise helps too.",
        ])
    if any(word in message_lower for word in ['dementia', 'alzheimer', 'cognitive decline']):
        return pick([
            "Dementia is a general term for memory loss and cognitive decline. Early detection and medical consultation are important.",
            "Alzheimer's is the most common form of dementia. Early diagnosis supports better planning and care.",
            "Risk factors include age, genetics, and lifestyle. Regular exercise, a healthy diet, and mental stimulation may help reduce risk.",
            "If you're concerned about dementia, please consult a healthcare provider for a proper evaluation.",
        ])
    if any(word in message_lower for word in ['exercise', 'activity', 'physical', 'workout', 'fitness']):
        return pick([
            "Regular aerobic exercise and strength training can improve cognitive function and reduce dementia risk.",
            "Exercise boosts brain blood flow and supports new brain cells. Aim for 150 minutes of moderate activity per week.",
            "Dancing, swimming, or gardening can be excellent for brain health.",
            "Even a daily 30-minute walk can improve memory and attention.",
        ])
    if any(word in message_lower for word in ['diet', 'food', 'nutrition', 'eat', 'eating']):
        return pick([
            "Favor a Mediterranean-style diet: fruits, vegetables, whole grains, lean proteins, and healthy fats.",
            "Omega-3s, antioxidants, and B vitamins support brain function—fish, nuts, berries, leafy greens.",
            "The MIND diet (Mediterranean + DASH) targets dementia risk reduction.",
            "Limit processed foods and added sugars; choose whole foods for optimal brain function.",
        ])
    if any(word in message_lower for word in ['sleep', 'rest', 'tired', 'insomnia', 'sleeping']):
        return pick([
            "Aim for 7–9 hours of quality sleep. Good sleep aids memory consolidation and cognitive function.",
            "Poor sleep can impair attention and decision-making. Create a relaxing sleep routine and limit screens before bed.",
            "Maintain a consistent sleep schedule and comfortable environment to improve sleep quality.",
            "If sleep issues persist, consider discussing them with a healthcare provider (e.g., to evaluate apnea).",
        ])
    if any(word in message_lower for word in ['stress', 'anxiety', 'worry', 'stressed', 'pressure']):
        return pick([
            "Try relaxation techniques like meditation, deep breathing, or yoga to manage stress.",
            "Regular exercise, mindfulness, and social support effectively reduce stress.",
            "High stress can impact memory—consider progressive muscle relaxation or guided imagery.",
            "If stress significantly affects daily life, seek professional support for coping strategies.",
        ])
    if any(word in message_lower for word in ['assessment', 'test', 'evaluation', 'check', 'screening']):
        return pick([
            "Our assessment monitors memory, speech, visual processing, and reaction time to track brain health.",
            "Regular assessments can detect early cognitive changes and inform timely interventions.",
            "We evaluate multiple cognitive domains to provide a clear picture of your brain health.",
            "Early detection supports better care and outcomes. Regular screening is beneficial.",
        ])
    if any(word in message_lower for word in ['brain', 'cognitive', 'mental', 'mind', 'intelligence']):
        return pick([
            "Brain health benefits from diet, exercise, sleep, social ties, and mental stimulation.",
            "Challenge your brain with new activities and lifelong learning to build cognitive reserve.",
            "Managing chronic conditions like diabetes and hypertension protects cognitive function.",
            "A holistic approach—nutrition, activity, sleep, connection—supports cognitive wellness.",
        ])
    return pick([
        "I'm here to help with brain health! Ask about memory, prevention, exercises, diet, sleep, or stress.",
        "I specialize in brain health and cognitive wellness. What would you like to explore today?",
        "Curious about maintaining brain health or preventing decline? I'm here to guide you.",
        "Ask me anything related to cognitive wellness, memory, or brain health maintenance.",
    ])


if __name__ == '__main__':
    port = int(os.getenv('PORT', '5000'))
    app.run(host='0.0.0.0', port=port, debug=True)
