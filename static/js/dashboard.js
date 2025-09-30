let userId = window.CURRENT_USER_ID;
const API_BASE_URL = (window.APP_CONFIG && window.APP_CONFIG.API_BASE_URL) || '';

document.addEventListener('DOMContentLoaded', () => {
    if (!userId) {
        window.location.href = '/login';
    } else {
        console.log('Dashboard loaded, fetching records...');
        fetchRecords();
        fetchHistory();
    }
    document.getElementById('historyForm').onsubmit = updateHistory;
});

function fetchRecords() {
    console.log('Fetching records for user:', userId);
    fetch(`${API_BASE_URL}/api/get_sessions/${userId}`)
        .then(res => {
            console.log('Records response status:', res.status);
            return res.json();
        })
        .then(data => {
            console.log('Records data received:', data);
            const tbody = document.getElementById('recordsBody');
            if (!tbody) {
                console.error('recordsBody element not found');
                return;
            }
            tbody.innerHTML = '';
            
            if (data.records && data.records.length > 0) {
                data.records.forEach(record => {
                    const row = tbody.insertRow();
                    row.innerHTML = `
                        <td>${new Date(record.timestamp).toLocaleDateString()}</td>
                        <td>${record.risk_score.toFixed(1)}</td>
                        <td>${record.cognitive}</td>
                        <td>${record.speech}</td>
                        <td>${record.puzzle ?? 0}</td>
                        <td>${record.behavior}</td>
                    `;
                });
                console.log(`Displayed ${data.records.length} records`);
            } else {
                tbody.innerHTML = '<tr><td colspan="6" style="text-align: center; color: #666;">No records found. Complete an assessment to see your data.</td></tr>';
                console.log('No records found');
            }
        })
        .catch(err => {
            console.error('Error fetching records:', err);
            const tbody = document.getElementById('recordsBody');
            if (tbody) {
                tbody.innerHTML = '<tr><td colspan="6" style="text-align: center; color: #ff6b6b;">Error loading records. Please try again.</td></tr>';
            }
        });
}

function fetchHistory() {
    fetch(`${API_BASE_URL}/api/get_medical_history/${userId}`)
        .then(res => res.json())
        .then(data => {
            if (Object.keys(data).length > 0) {
                document.getElementById('age').value = data.age || '';
                document.getElementById('previousDiagnoses').value = data.previous_diagnoses || '';
                document.getElementById('medications').value = data.medications || '';
                document.getElementById('historyDisplay').innerHTML = `
                    <p><strong>Age:</strong> ${data.age || 'Not set'}</p>
                    <p><strong>Previous Diagnoses:</strong> ${data.previous_diagnoses || 'None'}</p>
                    <p><strong>Medications:</strong> ${data.medications || 'None'}</p>
                    <p><strong>Last Updated:</strong> ${data.last_updated ? new Date(data.last_updated).toLocaleString() : 'Never'}</p>
                `;
            }
        })
        .catch(err => console.error('Error fetching history:', err));
}

function updateHistory(e) {
    e.preventDefault();
    const historyData = {
        user_id: userId,
        age: document.getElementById('age').value,
        previous_diagnoses: document.getElementById('previousDiagnoses').value,
        medications: document.getElementById('medications').value
    };
    fetch(`${API_BASE_URL}/api/save_medical_history`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(historyData)
    }).then(() => {
        fetchHistory();
        alert('History updated!');
    }).catch(err => console.error('Error updating history:', err));
}