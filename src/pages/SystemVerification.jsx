import { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import Webcam from 'react-webcam';
import { Camera, Mic, MonitorPlay, Wifi, AlertTriangle, CheckCircle2, Maximize, ShieldAlert, Key } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useDrives } from '../contexts/DriveContext';

export default function SystemVerification() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { drives, registerCandidateForDrive } = useDrives();
  
  const [step, setStep] = useState(1); // 1: Checks
  
  const [checks, setChecks] = useState({
    browser: { status: 'checking', message: 'Checking compatibility...' },
    internet: { status: 'checking', message: 'Checking ping...' },
    webcam: { status: 'checking', message: 'Requesting access...' },
    mic: { status: 'checking', message: 'Requesting access...' },
    fullscreen: { status: 'checking', message: 'Ready to enter' }
  });
  
  const [isReady, setIsReady] = useState(false);
  const webcamRef = useRef(null);

  useEffect(() => {
    // Simulate check progression
    setTimeout(() => setChecks(c => ({ ...c, browser: { status: 'passed', message: 'Chrome (Supported)' } })), 500);
    setTimeout(() => setChecks(c => ({ ...c, internet: { status: 'passed', message: 'Connected (45ms ping)' } })), 1000);
  }, []);

  const handleMediaSuccess = () => {
    setChecks(c => ({ 
      ...c, 
      webcam: { status: 'passed', message: 'Camera detected' },
      mic: { status: 'passed', message: 'Microphone detected' }
    }));
  };

  const handleMediaError = () => {
    setChecks(c => ({ 
      ...c, 
      webcam: { status: 'failed', message: 'Permission denied' },
      mic: { status: 'failed', message: 'Permission denied' }
    }));
  };

  const requestFullscreen = () => {
    if (document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().then(() => {
        setChecks(c => ({ ...c, fullscreen: { status: 'passed', message: 'Fullscreen active' } }));
        setIsReady(true);
      }).catch(() => {
        setChecks(c => ({ ...c, fullscreen: { status: 'failed', message: 'Failed to enter fullscreen' } }));
      });
    }
  };

  const CheckItem = ({ icon: Icon, title, data }) => (
    <div className="flex items-center justify-between p-4 bg-black/20 rounded-xl border border-white/5">
      <div className="flex items-center gap-4">
        <div className={`p-2 rounded-lg ${
          data.status === 'passed' ? 'bg-success/20 text-success' : 
          data.status === 'failed' ? 'bg-danger/20 text-danger' : 
          'bg-primary/20 text-primary animate-pulse'
        }`}>
          <Icon className="w-5 h-5" />
        </div>
        <div>
          <h4 className="font-bold text-white text-sm">{title}</h4>
          <p className="text-slate-400 text-xs mt-0.5">{data.message}</p>
        </div>
      </div>
      {data.status === 'passed' && <CheckCircle2 className="w-5 h-5 text-success" />}
      {data.status === 'failed' && <AlertTriangle className="w-5 h-5 text-danger" />}
      {data.status === 'checking' && <div className="w-4 h-4 border-2 border-primary border-t-transparent rounded-full animate-spin" />}
    </div>
  );

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="max-w-4xl w-full grid grid-cols-1 md:grid-cols-2 gap-8 items-start">
        
        {/* Left Side - Info & Video Preview */}
        <div className="space-y-6">
          <div>
            <h1 className="text-3xl font-black text-white mb-2">Security Verification</h1>
            <p className="text-slate-400 text-sm">Please complete system checks before entering the proctored environment.</p>
          </div>
          
          <div className="glass-panel p-2 rounded-2xl aspect-video bg-black/40 relative overflow-hidden border border-white/10 shadow-2xl">
            <Webcam
              audio={true}
              ref={webcamRef}
              onUserMedia={handleMediaSuccess}
              onUserMediaError={handleMediaError}
              className="w-full h-full object-cover rounded-xl"
              mirrored={true}
            />
            
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              {checks.webcam.status === 'passed' && (
                <div className="w-48 h-64 border-2 border-success/50 rounded-2xl relative">
                  <div className="absolute -top-3 left-1/2 -translate-x-1/2 bg-success text-black text-xs font-bold px-2 py-0.5 rounded">
                    Face Detected
                  </div>
                </div>
              )}
            </div>
          </div>
          
          <div className="bg-warning/10 border border-warning/20 p-4 rounded-xl flex gap-3 text-sm text-warning">
            <ShieldAlert className="w-5 h-5 shrink-0" />
            <p><strong>Warning:</strong> Navigating away, opening new tabs, or exiting fullscreen will result in a security violation. 3 violations will terminate your exam.</p>
          </div>
        </div>

        {/* Right Side - Checklists */}
        <div className="glass-panel p-6 rounded-2xl">
          <h3 className="font-bold text-white mb-6 text-lg">System Checks</h3>
          
          <div className="space-y-3 mb-8">
            <CheckItem icon={MonitorPlay} title="Browser Compatibility" data={checks.browser} />
            <CheckItem icon={Wifi} title="Internet Connection" data={checks.internet} />
            <CheckItem icon={Camera} title="Webcam Feed" data={checks.webcam} />
            <CheckItem icon={Mic} title="Microphone Audio" data={checks.mic} />
            <CheckItem icon={Maximize} title="Fullscreen Mode" data={checks.fullscreen} />
          </div>

          {!isReady ? (
            <button 
              onClick={requestFullscreen}
              disabled={checks.webcam.status !== 'passed'}
              className="w-full bg-primary hover:bg-primary/90 text-white font-bold py-3.5 rounded-xl transition-all disabled:opacity-50 flex items-center justify-center gap-2"
            >
              <Maximize className="w-5 h-5" /> Enter Fullscreen to Continue
            </button>
          ) : (
            <button 
              onClick={() => navigate('/candidate/coding')}
              className="w-full bg-success hover:bg-success/90 text-white font-bold py-3.5 rounded-xl transition-all animate-pulse flex items-center justify-center gap-2"
            >
              Start Interview Now <CheckCircle2 className="w-5 h-5" />
            </button>
          )}
        </div>

      </div>
    </div>
  );
}
