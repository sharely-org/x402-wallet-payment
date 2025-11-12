import { useState, useEffect } from 'react';
import toast, { Toaster } from 'react-hot-toast';
import { WalletConnect } from './components/WalletConnect';
import { useWallet } from './contexts/WalletContext';
import { api, updateApiClient, type PaymentOption, type Session } from './services/api';
import './App.css';

// Helper to manage session storage
const SESSION_STORAGE_KEY = 'x402_purchased_sessions';
const SESSION_LOG_KEY = 'x402_session_log';

interface PurchasedSession {
  endpoint: string;
  sessionId: string;
  purchasedAt: string;
}

interface SessionLogEntry {
  id: string;
  endpoint: string;
  sessionId: string;
  timestamp: string;
  optionName: string;
  result: any; // Store the full result
}

const savePurchasedSession = (endpoint: string, sessionId: string) => {
  const stored = localStorage.getItem(SESSION_STORAGE_KEY);
  const sessions: PurchasedSession[] = stored ? JSON.parse(stored) : [];

  // Remove old session for this endpoint if exists
  const filtered = sessions.filter(s => s.endpoint !== endpoint);

  // Add new session
  filtered.push({
    endpoint,
    sessionId,
    purchasedAt: new Date().toISOString(),
  });

  localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(filtered));
};

const getPurchasedSession = (endpoint: string): string | null => {
  const stored = localStorage.getItem(SESSION_STORAGE_KEY);
  if (!stored) return null;

  const sessions: PurchasedSession[] = JSON.parse(stored);
  const session = sessions.find(s => s.endpoint === endpoint);
  return session ? session.sessionId : null;
};

const saveSessionLog = (endpoint: string, sessionId: string, optionName: string, result: any) => {
  const stored = localStorage.getItem(SESSION_LOG_KEY);
  const logs: SessionLogEntry[] = stored ? JSON.parse(stored) : [];

  // Add new log entry
  logs.unshift({
    id: `${Date.now()}-${Math.random().toString(36).substring(2, 11)}`,
    endpoint,
    sessionId,
    timestamp: new Date().toISOString(),
    optionName,
    result,
  });

  // Keep only last 50 entries
  const trimmed = logs.slice(0, 50);

  localStorage.setItem(SESSION_LOG_KEY, JSON.stringify(trimmed));
};

const getSessionLogs = (): SessionLogEntry[] => {
  const stored = localStorage.getItem(SESSION_LOG_KEY);
  return stored ? JSON.parse(stored) : [];
};

function App() {
  const { walletClient, address } = useWallet();
  const [serverStatus, setServerStatus] = useState<string>('checking...');
  const [paymentOptions, setPaymentOptions] = useState<PaymentOption[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState<string | null>(null);
  const [sessionInput, setSessionInput] = useState<string>('');
  const [validationResult, setValidationResult] = useState<any>(null);
  const [sessionLogs, setSessionLogs] = useState<SessionLogEntry[]>([]);

  // Update API client when wallet address changes (not walletClient object)
  // This prevents infinite re-renders caused by walletClient object recreation
  useEffect(() => {
    updateApiClient(walletClient);
  }, [address, walletClient]);

  // Check server health on mount
  useEffect(() => {
    checkServerHealth();
    loadPaymentOptions();
    loadActiveSessions();
    loadSessionLogs();
  }, []);

  const checkServerHealth = async () => {
    try {
      const health = await api.getHealth();
      setServerStatus(`✅ Connected to ${health.config.network}`);
    } catch (error) {
      setServerStatus('❌ Server offline');
    }
  };

  const loadPaymentOptions = async () => {
    try {
      const data = await api.getPaymentOptions();
      setPaymentOptions(data.options);
    } catch (error) {
      console.error('Failed to load payment options:', error);
    }
  };

  const loadActiveSessions = async () => {
    try {
      const data = await api.getActiveSessions();
      setSessions(data.sessions);
    } catch (error) {
      console.error('Failed to load sessions:', error);
    }
  };

  const loadSessionLogs = () => {
    const logs = getSessionLogs();
    setSessionLogs(logs);
  };

  const handlePurchase = async (option: PaymentOption) => {
    const loadingKey = option.loadingKey || option.endpoint;
    setLoading(loadingKey);
    try {
      const result = await api.purchase(option.endpoint);
      await loadActiveSessions();

      // Save session ID for this endpoint
      if (result.sessionId) {
        savePurchasedSession(option.endpoint, result.sessionId);

        // Save to session log
        saveSessionLog(option.endpoint, result.sessionId, option.name, result);
        loadSessionLogs(); // Refresh the logs display

        toast.success(`✅ Purchase successful! Session saved.`);
      }

      setValidationResult({
        type: 'success',
        message: result.message,
        session: result.session,
        access: result.access,
        products: result.products,
      });
    } catch (error: any) {
      toast.error(`❌ ${error.message || 'Failed to complete purchase'}`);
      setValidationResult({
        type: 'error',
        message: error.message || 'Failed to complete purchase',
      });
    } finally {
      setLoading(null);
    }
  };

  const handleCheckResult = (option: PaymentOption) => {
    // Find the most recent log entry for this endpoint
    const logEntry = sessionLogs.find(log => log.endpoint === option.endpoint);

    if (!logEntry) {
      toast.error('No session found for this option. Please purchase first.');
      return;
    }

    // Scroll to the session log section
    const sessionLogSection = document.querySelector('.session-log-section');
    if (sessionLogSection) {
      sessionLogSection.scrollIntoView({ behavior: 'smooth', block: 'start' });

      // Highlight the corresponding log entry
      setTimeout(() => {
        const logElement = document.querySelector(`[data-log-id="${logEntry.id}"]`);
        if (logElement) {
          logElement.classList.add('highlight');
          setTimeout(() => {
            logElement.classList.remove('highlight');
          }, 2000);
        }
      }, 500);
    }

    // Show toast with the saved result
    const result = logEntry.result;
    toast.success(
      () => (
        <div style={{ maxWidth: '400px' }}>
          <div style={{ fontWeight: 'bold', marginBottom: '8px' }}>
            ✅ {option.name} - Saved Result
          </div>
          <div style={{ fontSize: '14px', color: '#666' }}>
            {result.message || 'Success!'}
          </div>
          {result.products && (
            <div style={{ marginTop: '8px', fontSize: '13px' }}>
              📦 {result.products.length} products returned
            </div>
          )}
          {result.session && (
            <div style={{ marginTop: '8px', fontSize: '13px' }}>
              🎫 Session: {result.session.type}
            </div>
          )}
          {result.access && (
            <div style={{ marginTop: '8px', fontSize: '13px' }}>
              🎫 Access: {result.access.type}
            </div>
          )}
          <div style={{ marginTop: '8px', fontSize: '12px', color: '#999' }}>
            Purchased: {new Date(logEntry.timestamp).toLocaleString()}
          </div>
        </div>
      ),
      { duration: 5000 }
    );

    // Also update the validation result display
    setValidationResult({
      type: 'success',
      message: result.message,
      session: result.session,
      access: result.access,
      products: result.products,
    });
  };

  const validateSession = async () => {
    if (!sessionInput.trim()) {
      setValidationResult({
        type: 'error',
        message: 'Please enter a session ID',
      });
      return;
    }

    try {
      const result = await api.validateSession(sessionInput);
      setValidationResult(result);
      if (result.valid && result.session?.type === 'onetime') {
        // Refresh sessions since one-time was just used
        await loadActiveSessions();
      }
    } catch (error: any) {
      setValidationResult({
        type: 'error',
        message: error.message || 'Failed to validate session',
      });
    }
  };

  return (
    <div className="app">
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 4000,
          style: {
            background: '#363636',
            color: '#fff',
          },
          success: {
            duration: 5000,
            iconTheme: {
              primary: '#10b981',
              secondary: '#fff',
            },
          },
          error: {
            iconTheme: {
              primary: '#ef4444',
              secondary: '#fff',
            },
          },
        }}
      />

      <header>
        <h1>x402 Wallet Payment</h1>
        <p>Test on base sepolia</p>
        <p>Use x402 to call certain product data services. This service accumulates anonymized, on-chain user order and product data. Based on reviews and a large volume of purchase data, it provides agents with more reliable and personalized product recommendations.</p>
        <div className="server-status">{serverStatus}</div>
      </header>

      <main>
        <section className="wallet-section">
          <h2>1. Connect Your Wallet</h2>
          <WalletConnect />
        </section>

        <section className="payment-section">
          <h2>2. Payment Options</h2>
          <div className="payment-grid">
            {paymentOptions.map((option) => {
              const loadingKey = option.loadingKey || option.endpoint;
              const isLoading = loading === loadingKey;
              const buttonText = option.buttonText || `Purchase ${option.name}`;
              const hasPurchased = !!getPurchasedSession(option.endpoint);

              return (
                <div key={option.endpoint} className="payment-card">
                  <h3>{option.name}</h3>
                  <p className="price">{option.price}</p>
                  <p className="description">{option.description}</p>

                  <div className="payment-actions">
                    <button
                      onClick={() => handlePurchase(option)}
                      disabled={isLoading}
                      className="action-btn primary"
                    >
                      {isLoading ? 'Processing...' : buttonText}
                    </button>

                    {hasPurchased && (
                      <button
                        onClick={() => handleCheckResult(option)}
                        disabled={isLoading}
                        className="action-btn secondary"
                        title="Check the result of your previous purchase"
                      >
                        🔍 Check Result
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className="validation-section">
          <h2>3. Validate Session</h2>
          <div className="session-validator">
            <input
              type="text"
              placeholder="Enter session ID"
              value={sessionInput}
              onChange={(e) => setSessionInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && validateSession()}
              className="session-input"
            />
            <button onClick={validateSession} className="validate-btn">
              Check Session
            </button>
          </div>
          
          {validationResult && (
            <div className={`validation-result ${validationResult.type || (validationResult.valid ? 'success' : 'error')}`}>
              {validationResult.message && <p>{validationResult.message}</p>}
              {validationResult.error && <p>❌ {validationResult.error}</p>}
              {validationResult.valid && (
                <div>
                  <p>✅ Session is valid!</p>
                  {validationResult.session && (
                    <div className="session-details">
                      <p><strong>Type:</strong> {validationResult.session.type}</p>
                      <p><strong>Created:</strong> {new Date(validationResult.session.createdAt).toLocaleString()}</p>
                      <p><strong>Expires:</strong> {new Date(validationResult.session.expiresAt).toLocaleString()}</p>
                      {validationResult.session.remainingTime && (
                        <p><strong>Remaining:</strong> {Math.floor(validationResult.session.remainingTime / 1000 / 60)} minutes</p>
                      )}
                    </div>
                  )}
                </div>
              )}
              {validationResult.session && !validationResult.valid && (
                <div className="session-details">
                  <p><strong>Session ID:</strong> {validationResult.session.id}</p>
                  <p><strong>Type:</strong> {validationResult.session.type}</p>
                  <p><strong>Status:</strong> {validationResult.error}</p>
                </div>
              )}
              {validationResult.access && (
                <div className="access-details">
                  <p><strong>Access ID:</strong> {validationResult.access.id}</p>
                  <p><strong>Valid for:</strong> {validationResult.access.validFor}</p>
                </div>
              )}
              {validationResult.products && validationResult.products.length > 0 && (
                <div className="products-list">
                  <h3>🎁 Recommended Products</h3>
                  <div className="products-grid">
                    {validationResult.products.map((product: any) => (
                      <div key={product.id} className="product-card">
                        {product.image && (
                          <img src={product.image} alt={product.name} className="product-image" />
                        )}
                        <h4>{product.name}</h4>
                        <p className="product-category">{product.category}</p>
                        <p className="product-price">{product.price}</p>
                        {product.rating && (
                          <p className="product-rating">⭐ {product.rating}</p>
                        )}
                        <p className="product-description">{product.description}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>

        {sessions.length > 0 && (
          <section className="sessions-section">
            <h2>Active Sessions</h2>
            <div className="sessions-list">
              {sessions.map((session) => (
                <div key={session.id} className="session-item">
                  <code>{session.id}</code>
                  <span className={`session-type ${session.type}`}>{session.type}</span>
                  <span className="session-expires">
                    Expires: {new Date(session.expiresAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </section>
        )}

        {sessionLogs.length > 0 && (
          <section className="session-log-section">
            <h2>📜 Session History</h2>
            <p className="section-description">
              All successful purchases and their results are logged here.
              One-time sessions are preserved even after use.
            </p>
            <div className="session-log-list">
              {sessionLogs.map((log) => (
                <div key={log.id} className="session-log-item" data-log-id={log.id}>
                  <div className="log-header">
                    <div className="log-title">
                      <span className="log-icon">🎫</span>
                      <strong>{log.optionName}</strong>
                    </div>
                    <div className="log-timestamp">
                      {new Date(log.timestamp).toLocaleString()}
                    </div>
                  </div>

                  <div className="log-details">
                    <div className="log-info">
                      <span className="log-label">Session ID:</span>
                      <code className="log-session-id">{log.sessionId}</code>
                    </div>
                    <div className="log-info">
                      <span className="log-label">Endpoint:</span>
                      <code className="log-endpoint">{log.endpoint}</code>
                    </div>
                  </div>

                  {log.result.message && (
                    <div className="log-message">
                      💬 {log.result.message}
                    </div>
                  )}

                  {log.result.session && (
                    <div className="log-session-info">
                      <span className="session-badge session-24hour">
                        24-Hour Session
                      </span>
                      <span className="log-validity">
                        Valid until: {new Date(log.result.session.expiresAt).toLocaleString()}
                      </span>
                    </div>
                  )}

                  {log.result.access && (
                    <div className="log-session-info">
                      <span className="session-badge session-onetime">
                        One-Time Access
                      </span>
                      <span className="log-validity">
                        {log.result.access.validFor}
                      </span>
                    </div>
                  )}

                  {log.result.products && log.result.products.length > 0 && (
                    <div className="log-products">
                      <div className="log-products-header">
                        📦 Products ({log.result.products.length})
                      </div>
                      <div className="log-products-grid">
                        {log.result.products.map((product: any) => (
                          <div key={product.id} className="log-product-card">
                            {product.image && (
                              <img
                                src={product.image}
                                alt={product.name}
                                className="log-product-image"
                              />
                            )}
                            <div className="log-product-info">
                              <div className="log-product-name">{product.name}</div>
                              <div className="log-product-price">{product.price}</div>
                              {product.rating && (
                                <div className="log-product-rating">⭐ {product.rating}</div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </main>

    </div>
  );
}

export default App; 