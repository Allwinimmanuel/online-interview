import { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronLeft, ChevronRight, Send, Play, CheckCircle2,
  Clock, AlertTriangle, Terminal, Code2, Loader2, ShieldCheck
} from 'lucide-react';
import Editor from '@monaco-editor/react';
import { useDrives } from '../contexts/DriveContext';
import { useAuth } from '../contexts/AuthContext';

// ── Piston language map ────────────────────────────────────────────────────────
const PISTON_LANGS = {
  javascript: { language: 'javascript', version: '*' },
  python:     { language: 'python',     version: '3.10.0' },
  java:       { language: 'java',       version: '15.0.2' },
  cpp:        { language: 'c++',        version: '*' },
  c:          { language: 'c',          version: '*' },
};

// ── Boilerplate starter code from Online-Compiler-main ────────────────────────
const LANGUAGE_BOILERPLATE = {
  javascript: `\nfunction processData(input){\n\t//write your code here\n}\n\nprocess.stdin.resume();\nprocess.stdin.setEncoding("ascii");\n_input = "";\nprocess.stdin.on("data", function (input) {\n\t_input += input;\n});\n\nprocess.stdin.on("end", function () {\n\tprocessData(_input);\n});`,
  python: `'''\n# Sample code to perform I/O:\n\ntry:\n\tname = input()\t\t# Reading input from STDIN\n\tprint('Hi, %s.' % name)\t\t# Writing output to STDOUT\nexcept EOFError as e:\n\tprint(e)\n'''\n\n# Write your code here`,
  java: `\n/*\n*uncomment this if you want to read input.\n//imports for BufferedReader\nimport java.io.BufferedReader;\nimport java.io.InputStreamReader;\n\n//import for Scanner and other utility classes\nimport java.util.*;\n*/\n\nclass Main {\n\tpublic static void main(String args[] ) throws Exception {\n\t/* Sample code to perform I/O:\n\t* Use either of these methods for input\n\t\t//BufferedReader\n\tBufferedReader br = new BufferedReader(new InputStreamReader(System.in));\n\tString name = br.readLine();\t\t// Reading input from STDIN\n\tSystem.out.println("Hi, " + name +".");\t// Writing output to STDOUT\n\n\t//Scanner\n\tScanner s = new Scanner(System.in);\n\tString name = s.nextLine();\t\t// Reading input from STDIN\n\tSystem.out.println("Hi," + name + ".");\t// Writing output to STDOUT\n\n\t*/\n\t\n\t// Write your code here\n\t\n\t}\n}`,
  cpp: `\n// Sample code to perform I/O:\n\n#include <iostream>\n\nusing namespace std;\n\nint main() {\n\tint num;\n\tcin >> num;\t\t\t// Reading input from STDIN\n\tcout << "Input number is " << num << endl;\t// Writing output to STDOUT\n}\n\n\n// Write your code here`,
  c: `\n// Sample code to perform I/O:\n\n#include <stdio.h>\n\nint main() {\n\tint num;\n\tscanf("%d",&num);\t\t\t// Reading input from STDIN\n\tprintf("Input number is %d",num);\t// Writing output to STDOUT\n\treturn 0;\n}\n\n\n// Write your code here`
};

// ── Execute a single testcase via local compiler ────────────────────────────────
async function runSingle(code, language, stdin) {
  const res = await fetch('/api/compile', {
    method:  'POST',
    headers: { 'Content-Type': 'application/json' },
    body:    JSON.stringify({
      language: language,
      code:     code,
      stdin:    stdin || '',
    }),
  });
  return res.json();
}

// ── Determine error type from Piston response ──────────────────────────────────
function classifyResult(data) {
  if (data.compile && data.compile.code !== 0) {
    return { type: 'CompilationError', message: data.compile.stderr || data.compile.output };
  }
  if (data.run) {
    if (data.run.signal === 'SIGKILL' || (data.run.wall_time && data.run.wall_time > 5000)) {
      return { type: 'TimeLimitExceeded', message: 'Time Limit Exceeded' };
    }
    if (data.run.memory && data.run.memory > 256 * 1024) {
      return { type: 'MemoryLimitExceeded', message: 'Memory Limit Exceeded' };
    }
    if (data.run.code !== 0 && (data.run.stderr || data.run.signal)) {
      return { type: 'RuntimeError', message: data.run.stderr || data.run.output };
    }
    return { type: 'OK', output: (data.run.stdout || data.run.output || '').trim() };
  }
  return { type: 'RuntimeError', message: 'Unknown error' };
}

// ── Persist Key builders ───────────────────────────────────────────────────────
const key = (driveId, roundId, suffix) => `coding_${driveId}_${roundId}_${suffix}`;

export default function CandidateCodingEnv() {
  const navigate  = useNavigate();
  const { user }  = useAuth();

  // ── Session ────────────────────────────────────────────────────────────────
  const session     = JSON.parse(localStorage.getItem('active_candidate_session') || '{}');
  const driveId     = session.driveId || 'drv-001';
  const candidateId = session.id      || 'CAND-0000';

  const { submitRound, roundSchedules, isCandidateEligible, hasCandidateSubmittedRound } = useDrives();

  // ── Determine active schedule ──────────────────────────────────────────────
  let activeSchedule = null;
  const driveSchedules = roundSchedules[driveId];
  if (driveSchedules) {
    const ids = Object.keys(driveSchedules).sort((a, b) => Number(a) - Number(b));
    for (const id of ids) {
      if (isCandidateEligible(user?.email, driveId, id)) {
        if (!hasCandidateSubmittedRound(user?.email, driveId, id)) {
          activeSchedule = driveSchedules[id];
          break;
        }
      }
    }
  }

  const roundId    = activeSchedule?.roundId || '1';
  const questions  = activeSchedule?.questions || [];
  const hasCoding  = questions.some(q => q.type === 'coding');
  const examType   = hasCoding ? 'coding' : 'mcq';

  // Enforce the interviewer's numQuestions cap — prevents stale localStorage
  // from showing more questions than the interviewer actually configured.
  const allCodingQs = questions.filter(q => q.type === 'coding');
  const configuredCount = Number(activeSchedule?.numQuestions) || allCodingQs.length;
  const codingQs   = allCodingQs.slice(0, configuredCount);

  // ── Restore persisted state ────────────────────────────────────────────────
  const getPersistedIdx  = () => Number(localStorage.getItem(key(driveId, roundId, 'idx'))  || 0);
  const getPersistedLang = () => localStorage.getItem(key(driveId, roundId, 'lang'))         || 'javascript';
  const getPersistedTime = () => {
    const saved = localStorage.getItem(key(driveId, roundId, 'timer'));
    if (saved) return Number(saved);
    return (activeSchedule?.duration || 60) * 60;
  };
  const getPersistedCode = (idx, lang) => {
    const saved = localStorage.getItem(key(driveId, roundId, `code_${idx}_${lang}`));
    return saved || codingQs[idx]?.starterCode?.[lang] || LANGUAGE_BOILERPLATE[lang] || '// Write your solution here\n';
  };

  // ── State ──────────────────────────────────────────────────────────────────
  const [currentIdx,   setCurrentIdx]   = useState(getPersistedIdx);
  const [language,     setLanguage]     = useState(getPersistedLang);
  const [code,         setCode]         = useState(() => getPersistedCode(getPersistedIdx(), getPersistedLang()));
  const [mcqAnswers,   setMcqAnswers]   = useState(() => {
    const s = localStorage.getItem(key(driveId, roundId, 'mcq'));
    return s ? JSON.parse(s) : {};
  });
  const [output,       setOutput]       = useState(null); // stores array of testcase results or simple string
  const [isRunning,    setIsRunning]    = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitted,    setSubmitted]    = useState(false);
  const [submitResult, setSubmitResult] = useState(null);
  const [timeLeft,     setTimeLeft]     = useState(getPersistedTime);
  const [activeTab,    setActiveTab]    = useState('testcases');

  const startTime = useRef(Date.now());

  // ── Persist index / language / timer ────────────────────────────────────────
  useEffect(() => {
    localStorage.setItem(key(driveId, roundId, 'idx'), currentIdx);
  }, [currentIdx]);

  useEffect(() => {
    localStorage.setItem(key(driveId, roundId, 'lang'), language);
  }, [language]);

  useEffect(() => {
    localStorage.setItem(key(driveId, roundId, 'mcq'), JSON.stringify(mcqAnswers));
  }, [mcqAnswers]);

  // ── Persist code whenever it changes ────────────────────────────────────────
  useEffect(() => {
    localStorage.setItem(key(driveId, roundId, `code_${currentIdx}_${language}`), code);
  }, [code]);

  // ── On question or language change → restore persisted code ─────────────────
  useEffect(() => {
    if (examType === 'coding') {
      setCode(getPersistedCode(currentIdx, language));
      setOutput('');
      setActiveTab('testcases');
    }
  }, [currentIdx, language]);

  // ── Timer ──────────────────────────────────────────────────────────────────
  const autoSubmitRef = useRef(false);
  useEffect(() => {
    const interval = setInterval(() => {
      setTimeLeft(t => {
        const next = t - 1;
        localStorage.setItem(key(driveId, roundId, 'timer'), next);
        if (next <= 0) {
          clearInterval(interval);
          if (!autoSubmitRef.current) {
            autoSubmitRef.current = true;
            handleSubmit();
          }
          return 0;
        }
        return next;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, []);  // run once on mount

  const formatTime = (secs) => {
    const m = Math.floor(secs / 60).toString().padStart(2, '0');
    const s = (secs % 60).toString().padStart(2, '0');
    return `${m}:${s}`;
  };
  const isWarning = timeLeft < 300;

  // ── MCQ selection ──────────────────────────────────────────────────────────
  const selectAnswer = (qId, optionIdx) => {
    setMcqAnswers(prev => ({ ...prev, [qId]: optionIdx }));
  };

  // ── Current coding question ────────────────────────────────────────────────
  const currentCodingQ = codingQs[currentIdx] || codingQs[0];

  // ── RUN: visible testcases only ────────────────────────────────────────────
  const handleRun = useCallback(async () => {
    if (isRunning) return;
    setIsRunning(true);
    setActiveTab('result');
    setOutput([{ status: 'Running...' }]);

    const visibleTcs = currentCodingQ?.visibleTestcases || [];

    // Fallback: no testcases — just run free
    if (visibleTcs.length === 0) {
      try {
        const data = await runSingle(code, language, '');
        const res  = classifyResult(data);
        setOutput([{ 
          isFallback: true, 
          status: res.type === 'OK' ? 'Finished' : 'Error',
          type: res.type,
          actual: res.type === 'OK' ? (res.output || '(no output)') : res.message 
        }]);
      } catch {
        setOutput([{ isFallback: true, status: 'Error', type: 'NetworkError', actual: '⚠ Could not connect to compiler.' }]);
      }
      setIsRunning(false);
      return;
    }

    const results = [];
    let passed = 0;

    for (let i = 0; i < visibleTcs.length; i++) {
      const tc = visibleTcs[i];
      try {
        const data = await runSingle(code, language, tc.input);
        const res  = classifyResult(data);

        if (res.type !== 'OK') {
          results.push({
            tcIdx: i,
            input: tc.input,
            expected: tc.expected,
            actual: '',
            type: res.type,
            message: res.message,
            status: 'Error'
          });
          continue;
        }

        const got      = res.output;
        const expected = tc.expected.trim();
        if (got === expected) {
          passed++;
          results.push({ tcIdx: i, input: tc.input, expected, actual: got, type: 'OK', status: 'Pass' });
        } else {
          results.push({ tcIdx: i, input: tc.input, expected, actual: got, type: 'OK', status: 'Fail' });
        }
      } catch {
        results.push({ tcIdx: i, input: tc.input, expected: tc.expected, type: 'NetworkError', message: 'Network error', status: 'Error' });
      }
    }

    setOutput(results);
    setIsRunning(false);
  }, [code, language, currentCodingQ, isRunning]);

  // ── SUBMIT: all hidden + visible testcases ─────────────────────────────────
  const handleSubmit = useCallback(async () => {
    if (isSubmitting || submitted) return;
    setIsSubmitting(true);

    let score = 0;
    let timeTaken = `${Math.floor((Date.now() - startTime.current) / 60000)}m`;

    if (examType === 'mcq') {
      // MCQ scoring
      const mcqQs = questions.filter(q => q.type === 'mcq');
      const correct = mcqQs.filter(q => mcqAnswers[q.id] === q.answer).length;
      score = mcqQs.length > 0 ? Math.round((correct / mcqQs.length) * 100) : 0;
      submitRound(candidateId, driveId, roundId, score, Math.round(score * 0.95), timeTaken);
      setSubmitted(true);
      setIsSubmitting(false);
      setTimeout(() => navigate('/candidate/home'), 3000);
      return;
    }

    // ── Coding: evaluate all hidden testcases ──────────────────────────────
    const hiddenTcs  = currentCodingQ?.hiddenTestcases  || [];
    const visibleTcs = currentCodingQ?.visibleTestcases || [];
    const allTcs     = [...visibleTcs, ...hiddenTcs];

    let passedCount = 0;
    let failedCount = 0;
    let totalRuntime = 0;
    let firstError = null;
    const questionResults = [];

    for (let i = 0; i < allTcs.length; i++) {
      const tc = allTcs[i];
      try {
        const t0   = Date.now();
        const data = await runSingle(code, language, tc.input);
        const rt   = Date.now() - t0;
        totalRuntime += rt;
        const res  = classifyResult(data);

        if (res.type !== 'OK') {
          failedCount++;
          if (!firstError) firstError = res.type;
          questionResults.push({ input: tc.input, expected: tc.expected, actual: '', status: res.type });
        } else {
          const got = res.output;
          if (got === tc.expected.trim()) {
            passedCount++;
            questionResults.push({ input: tc.input, expected: tc.expected, actual: got, status: 'Pass' });
          } else {
            failedCount++;
            questionResults.push({ input: tc.input, expected: tc.expected, actual: got, status: 'Fail' });
          }
        }
      } catch {
        failedCount++;
        if (!firstError) firstError = 'NetworkError';
        questionResults.push({ input: tc.input, expected: tc.expected, actual: '', status: 'NetworkError' });
      }
    }

    const total          = allTcs.length || 1;
    const passPercent    = Math.round((passedCount / total) * 100);
    score                = passPercent;
    const avgRuntime     = total > 0 ? Math.round(totalRuntime / total) : 0;

    let verdict = 'Failed';
    if      (passedCount === total) verdict = 'Accepted';
    else if (passedCount > 0)       verdict = 'Partially Passed';
    else if (firstError === 'CompilationError') verdict = 'Compilation Error';
    else if (firstError === 'TimeLimitExceeded') verdict = 'Time Limit Exceeded';
    else if (firstError === 'MemoryLimitExceeded') verdict = 'Memory Limit Exceeded';
    else if (firstError === 'RuntimeError')     verdict = 'Runtime Error';

    const metrics = {
      languageUsed:    language,
      codeSubmitted:   code,
      runtime:         `${avgRuntime}ms`,
      memoryUsage:     'N/A',
      passPercentage:  passPercent,
      passedCount,
      failedCount,
      totalTestcases:  total,
      verdict,
      submissionTime:  new Date().toISOString(),
      questionResults,
    };

    submitRound(candidateId, driveId, roundId, score, Math.round(score * 0.95), timeTaken, metrics);

    // Clean up persisted coding state
    localStorage.removeItem(key(driveId, roundId, 'timer'));
    localStorage.removeItem(key(driveId, roundId, 'idx'));

    setSubmitResult(metrics);
    setSubmitted(true);
    setIsSubmitting(false);
    setTimeout(() => navigate('/candidate/home'), 6000);
  }, [code, language, currentCodingQ, examType, isSubmitting, submitted, mcqAnswers, questions]);

  // ── Navigation helpers ─────────────────────────────────────────────────────
  const goToQuestion = (idx) => {
    if (idx < 0 || idx >= codingQs.length) return;
    setCurrentIdx(idx);
  };

  // ── Submitting screen ──────────────────────────────────────────────────────
  if (isSubmitting) {
    return (
      <div className="min-h-screen bg-[#0b1121] flex items-center justify-center font-sans">
        <div className="text-center">
          <Loader2 className="w-16 h-16 text-blue-400 mx-auto mb-6 animate-spin" />
          <h1 className="text-2xl font-bold text-white mb-2">Evaluating Your Solution...</h1>
          <p className="text-slate-400">Running hidden test cases. Please wait.</p>
        </div>
      </div>
    );
  }

  // ── Submitted screen ───────────────────────────────────────────────────────
  if (submitted && submitResult) {
    const { verdict, passedCount, totalTestcases, passPercentage, runtime, languageUsed } = submitResult;
    const isAccepted = verdict === 'Accepted';
    const iconColor  = isAccepted ? 'text-green-400' : passedCount > 0 ? 'text-yellow-400' : 'text-red-400';
    return (
      <div className="min-h-screen bg-[#0b1121] flex items-center justify-center font-sans p-6">
        <div className="bg-[#0f172a] border border-white/10 rounded-2xl p-8 max-w-md w-full text-center shadow-2xl">
          <ShieldCheck className={`w-16 h-16 ${iconColor} mx-auto mb-4`} />
          <h1 className="text-2xl font-bold text-white mb-1">Round Submitted</h1>
          <p className={`text-lg font-semibold mb-6 ${iconColor}`}>{verdict}</p>
          <div className="grid grid-cols-3 gap-4 mb-6">
            <div className="bg-white/5 rounded-xl p-3">
              <div className="text-2xl font-bold text-white">{passedCount}/{totalTestcases}</div>
              <div className="text-[11px] text-slate-400 mt-1">Test Cases</div>
            </div>
            <div className="bg-white/5 rounded-xl p-3">
              <div className="text-2xl font-bold text-white">{passPercentage}%</div>
              <div className="text-[11px] text-slate-400 mt-1">Score</div>
            </div>
            <div className="bg-white/5 rounded-xl p-3">
              <div className="text-2xl font-bold text-white">{runtime}</div>
              <div className="text-[11px] text-slate-400 mt-1">Avg Runtime</div>
            </div>
          </div>
          <div className="text-xs text-slate-500 bg-white/5 rounded-lg p-3 mb-4 text-left">
            <span className="font-semibold text-slate-400">Language:</span> {languageUsed}
          </div>
          <p className="text-slate-500 text-sm">Redirecting to home in 6 seconds...</p>
        </div>
      </div>
    );
  }

  if (submitted) {
    return (
      <div className="min-h-screen bg-[#0b1121] flex items-center justify-center font-sans">
        <div className="text-center">
          <CheckCircle2 className="w-20 h-20 text-green-400 mx-auto mb-4" />
          <h1 className="text-3xl font-bold text-white mb-2">Exam Submitted!</h1>
          <p className="text-slate-400">Your responses have been recorded. Redirecting...</p>
        </div>
      </div>
    );
  }

  // ── No questions fallback ──────────────────────────────────────────────────
  if (questions.length === 0) {
    return (
      <div className="min-h-screen bg-[#0b1121] flex items-center justify-center font-sans text-center p-8">
        <div>
          <AlertTriangle className="w-12 h-12 text-yellow-500 mx-auto mb-4" />
          <h2 className="text-2xl font-bold text-white mb-2">No Questions Available</h2>
          <p className="text-slate-400 mb-6">The interviewer hasn't generated questions yet. Please wait.</p>
          <button onClick={() => navigate('/candidate/home')} className="text-[#3b82f6] hover:underline text-sm">← Back to Home</button>
        </div>
      </div>
    );
  }

  // ── MCQ Exam ───────────────────────────────────────────────────────────────
  if (examType === 'mcq') {
    const currentQ = questions[currentIdx];
    const answered = Object.keys(mcqAnswers).length;
    const progress = Math.round((answered / questions.length) * 100);

    return (
      <div className="min-h-screen bg-[#0b1121] font-sans flex flex-col">
        {/* Top Bar */}
        <header className="flex items-center justify-between px-6 py-3 bg-[#0f172a] border-b border-white/5">
          <div className="text-white font-bold">Round {roundId}: {activeSchedule?.roundName}</div>
          <div className={`flex items-center gap-2 font-mono font-bold text-lg px-4 py-1.5 rounded-lg ${isWarning ? 'bg-red-500/20 text-red-400 border border-red-500/30' : 'bg-white/5 text-white border border-white/10'}`}>
            <Clock className="w-4 h-4" /> {formatTime(timeLeft)}
          </div>
          <div className="text-slate-400 text-sm">{answered}/{questions.length} answered</div>
        </header>

        <div className="flex flex-1 overflow-hidden">
          {/* Question Panel */}
          <div className="flex-1 flex flex-col p-6 max-w-3xl mx-auto w-full">
            <div className="w-full h-1.5 bg-white/10 rounded-full mb-6">
              <div className="h-1.5 bg-[#3b82f6] rounded-full transition-all" style={{ width: `${progress}%` }} />
            </div>
            <div className="bg-[#1a2332]/70 border border-white/5 rounded-2xl p-6 mb-6 flex-1">
              <div className="flex items-center justify-between mb-4">
                <span className="text-xs font-bold text-[#3b82f6] bg-[#3b82f6]/10 px-3 py-1 rounded-full border border-[#3b82f6]/20">
                  Q{currentIdx + 1} of {questions.length}
                </span>
                {mcqAnswers[currentQ?.id] !== undefined && (
                  <span className="text-xs text-green-400 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Answered
                  </span>
                )}
              </div>
              <p className="text-white text-lg font-medium leading-relaxed mb-6">{currentQ?.q}</p>
              <div className="space-y-3">
                {currentQ?.options?.map((opt, idx) => (
                  <button
                    key={idx}
                    onClick={() => selectAnswer(currentQ.id, idx)}
                    className={`w-full text-left px-4 py-3.5 rounded-xl border text-sm font-medium transition-all ${
                      mcqAnswers[currentQ.id] === idx
                        ? 'bg-[#3b82f6]/20 border-[#3b82f6]/60 text-white'
                        : 'bg-[#0f172a]/60 border-white/10 text-slate-300 hover:border-[#3b82f6]/30 hover:bg-[#3b82f6]/5'
                    }`}
                  >
                    <span className="font-bold mr-3 text-[#3b82f6]">{String.fromCharCode(65 + idx)}.</span>
                    {opt}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between">
              <button
                onClick={() => setCurrentIdx(i => Math.max(0, i - 1))}
                disabled={currentIdx === 0}
                className="flex items-center gap-2 px-4 py-2 rounded-lg bg-white/5 text-slate-300 hover:bg-white/10 disabled:opacity-30 disabled:cursor-not-allowed text-sm font-medium transition-colors"
              >
                <ChevronLeft className="w-4 h-4" /> Previous
              </button>
              {currentIdx < questions.length - 1 ? (
                <button
                  onClick={() => setCurrentIdx(i => i + 1)}
                  className="flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2563eb] hover:bg-[#1d4ed8] text-white text-sm font-medium transition-colors"
                >
                  Next <ChevronRight className="w-4 h-4" />
                </button>
              ) : (
                <button
                  onClick={handleSubmit}
                  className="flex items-center gap-2 px-6 py-2 rounded-lg bg-green-600 hover:bg-green-500 text-white text-sm font-bold transition-colors"
                >
                  <Send className="w-4 h-4" /> Submit Exam
                </button>
              )}
            </div>
          </div>

          {/* Question Navigator */}
          <aside className="w-56 bg-[#0f172a] border-l border-white/5 p-4 overflow-y-auto hidden md:block">
            <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-3">Questions</p>
            <div className="grid grid-cols-5 gap-1.5">
              {questions.map((q, idx) => (
                <button
                  key={q.id}
                  onClick={() => setCurrentIdx(idx)}
                  className={`w-8 h-8 rounded-lg text-xs font-bold transition-all ${
                    idx === currentIdx
                      ? 'bg-[#3b82f6] text-white'
                      : mcqAnswers[q.id] !== undefined
                      ? 'bg-green-500/20 text-green-400 border border-green-500/30'
                      : 'bg-white/5 text-slate-400 hover:bg-white/10'
                  }`}
                >
                  {idx + 1}
                </button>
              ))}
            </div>
            <div className="mt-6 space-y-2">
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <div className="w-4 h-4 rounded bg-green-500/20 border border-green-500/30" /> Answered
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <div className="w-4 h-4 rounded bg-white/5" /> Not answered
              </div>
            </div>
            <button
              onClick={handleSubmit}
              className="mt-6 w-full bg-green-600 hover:bg-green-500 text-white text-xs font-bold py-2.5 rounded-lg transition-colors flex items-center justify-center gap-1.5"
            >
              <Send className="w-3.5 h-3.5" /> Submit All
            </button>
          </aside>
        </div>
      </div>
    );
  }

  // ── CODING Exam ────────────────────────────────────────────────────────────
  return (
    <div className="h-screen bg-[#0b1121] font-sans flex flex-col overflow-hidden">
      {/* Top Bar */}
      <header className="flex items-center justify-between px-6 py-3 bg-[#0f172a] border-b border-white/5 shrink-0">
        <div className="text-white font-bold">Round {roundId}: {activeSchedule?.roundName}</div>
        <div className="flex items-center gap-3">
          <span className="text-slate-400 text-sm">Problem {currentIdx + 1}/{codingQs.length}</span>
          <div className={`flex items-center gap-2 font-mono font-bold px-3 py-1.5 rounded-lg text-sm ${isWarning ? 'bg-red-500/20 text-red-400' : 'bg-white/5 text-white'}`}>
            <Clock className="w-4 h-4" /> {formatTime(timeLeft)}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={language}
            onChange={e => setLanguage(e.target.value)}
            className="bg-[#1a2332] border border-white/10 text-white rounded-lg px-3 py-1.5 text-sm focus:outline-none focus:border-[#3b82f6]"
          >
            <option value="javascript">JavaScript</option>
            <option value="python">Python</option>
            <option value="java">Java</option>
            <option value="cpp">C++</option>
            <option value="c">C</option>
          </select>
          <button
            onClick={handleRun}
            disabled={isRunning}
            className="flex items-center gap-1.5 bg-white/10 hover:bg-white/20 text-white px-4 py-1.5 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50"
          >
            {isRunning ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {isRunning ? 'Running...' : 'Run'}
          </button>
          <button
            onClick={handleSubmit}
            className="flex items-center gap-1.5 bg-[#2563eb] hover:bg-[#1d4ed8] text-white px-4 py-1.5 rounded-lg text-sm font-semibold transition-colors"
          >
            <Send className="w-4 h-4" /> Submit
          </button>
        </div>
      </header>

      <div className="flex flex-1 overflow-hidden">
        {/* Problem Description */}
        <div className="w-96 bg-[#0f172a] border-r border-white/5 overflow-y-auto p-5 shrink-0">
          <div className="flex items-center gap-2 mb-4">
            <span className="text-[10px] font-bold px-2 py-0.5 bg-[#2563eb]/20 text-[#3b82f6] border border-[#3b82f6]/20 rounded">
              Problem {currentIdx + 1}
            </span>
            {codingQs.length > 1 && (
              <div className="flex gap-1 ml-auto">
                <button
                  onClick={() => goToQuestion(currentIdx - 1)}
                  disabled={currentIdx === 0}
                  className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10 disabled:opacity-30"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  onClick={() => goToQuestion(currentIdx + 1)}
                  disabled={currentIdx === codingQs.length - 1}
                  className="p-1 rounded text-slate-400 hover:text-white hover:bg-white/10 disabled:opacity-30"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
          <h2 className="text-white font-bold text-lg mb-3">{currentCodingQ?.title}</h2>
          <pre className="text-slate-300 text-sm leading-relaxed whitespace-pre-wrap font-sans">
            {currentCodingQ?.description}
          </pre>

          {/* Question navigation grid */}
          {codingQs.length > 1 && (
            <div className="mt-6 border-t border-white/5 pt-4">
              <p className="text-[10px] font-semibold text-slate-500 uppercase tracking-wider mb-2">Problems</p>
              <div className="flex flex-wrap gap-1.5">
                {codingQs.map((q, idx) => (
                  <button
                    key={q.id}
                    onClick={() => goToQuestion(idx)}
                    className={`w-8 h-8 rounded-lg text-xs font-bold transition-all ${
                      idx === currentIdx
                        ? 'bg-[#3b82f6] text-white'
                        : 'bg-white/5 text-slate-400 hover:bg-white/10'
                    }`}
                  >
                    {idx + 1}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Code Editor */}
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="flex-1 relative border-b border-white/5">
            <Editor
              height="100%"
              language={language === 'cpp' ? 'cpp' : language}
              theme="vs-dark"
              value={code}
              onChange={val => setCode(val || '')}
              options={{
                minimap: { enabled: false },
                fontSize: 14,
                fontFamily: "'JetBrains Mono', 'Fira Code', Consolas, monospace",
                padding: { top: 16 },
                scrollBeyondLastLine: false,
                roundedSelection: false,
                smoothScrolling: true,
                cursorBlinking: 'smooth',
                quickSuggestions: true,
                suggestOnTriggerCharacters: true,
              }}
            />
          </div>

          {/* Bottom Panel (Testcases / Output) */}
          <div className="h-64 bg-[#1e1e1e] flex flex-col shrink-0 border-t border-white/5 shadow-xl">
            {/* Tabs */}
            <div className="flex items-center gap-1 bg-[#1a1a1a] px-2 pt-2">
              <button
                onClick={() => setActiveTab('testcases')}
                className={`flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-t-lg transition-colors ${
                  activeTab === 'testcases' ? 'bg-[#1e1e1e] text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Code2 className="w-3.5 h-3.5" /> Testcases
              </button>
              <button
                onClick={() => setActiveTab('result')}
                className={`flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-t-lg transition-colors ${
                  activeTab === 'result' ? 'bg-[#1e1e1e] text-green-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Terminal className="w-3.5 h-3.5" /> Console Output
              </button>
            </div>

            {/* Panel Content */}
            <div className="flex-1 overflow-y-auto p-4 bg-[#1e1e1e]">
              {activeTab === 'testcases' && (
                <div className="space-y-4">
                  {(currentCodingQ?.visibleTestcases || []).map((tc, i) => (
                    <div key={i} className="bg-black/20 rounded-lg p-3 border border-white/5">
                      <div className="text-xs font-bold text-slate-500 mb-2 uppercase tracking-wide">Test Case {i + 1}</div>
                      <div className="grid grid-cols-2 gap-4">
                        <div>
                          <div className="text-[10px] text-slate-500 mb-1 uppercase">Input</div>
                          <pre className="font-mono text-xs text-slate-300 bg-black/40 p-2 rounded">{tc.input}</pre>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-500 mb-1 uppercase">Expected Output</div>
                          <pre className="font-mono text-xs text-slate-300 bg-black/40 p-2 rounded">{tc.expected}</pre>
                        </div>
                      </div>
                    </div>
                  ))}
                  {(!currentCodingQ?.visibleTestcases || currentCodingQ.visibleTestcases.length === 0) && (
                    <div className="text-sm text-slate-500">No visible test cases for this problem.</div>
                  )}
                </div>
              )}

              {activeTab === 'result' && (
                <div className="h-full space-y-4">
                  {!output ? (
                    <div className="text-sm text-slate-500 font-mono">Click "Run" to execute your code.</div>
                  ) : Array.isArray(output) && output.length > 0 && output[0].status === 'Running...' ? (
                    <div className="text-sm text-[#3b82f6] font-mono flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> Compiling & Executing...
                    </div>
                  ) : Array.isArray(output) ? (
                    output.map((res, i) => (
                      <div key={i} className="bg-black/20 rounded-lg p-3 border border-white/5 font-mono">
                        {res.isFallback ? (
                          <>
                            <div className={res.status === 'Error' ? 'text-red-400 font-bold mb-2' : 'text-green-400 font-bold mb-2'}>
                              {res.type !== 'OK' ? res.type : 'Execution Finished'}
                            </div>
                            <div className="text-xs text-slate-500 mb-1">Output:</div>
                            <pre className="text-xs text-slate-300 bg-black/40 p-2 rounded whitespace-pre-wrap">{res.actual}</pre>
                          </>
                        ) : (
                          <>
                            <div className="flex items-center gap-2 mb-2 pb-2 border-b border-white/5">
                              <span className="text-xs font-bold text-slate-500 uppercase">Case {res.tcIdx + 1}</span>
                              {res.status === 'Pass' && <span className="text-green-400 text-xs font-bold bg-green-500/10 px-2 py-0.5 rounded">✅ Accepted</span>}
                              {res.status === 'Fail' && <span className="text-red-400 text-xs font-bold bg-red-500/10 px-2 py-0.5 rounded">❌ Wrong Answer</span>}
                              {res.status === 'Error' && <span className="text-orange-400 text-xs font-bold bg-orange-500/10 px-2 py-0.5 rounded">⚠ {res.type}</span>}
                            </div>
                            <div className="space-y-3">
                              <div>
                                <div className="text-[10px] text-slate-500 mb-1 uppercase">Input</div>
                                <pre className="text-xs text-slate-300 bg-black/40 p-2 rounded whitespace-pre-wrap">{res.input}</pre>
                              </div>
                              {res.status === 'Error' ? (
                                <div>
                                  <div className="text-[10px] text-orange-400 mb-1 uppercase">Error Details</div>
                                  <pre className="text-xs text-orange-300 bg-orange-500/10 border border-orange-500/20 p-2 rounded whitespace-pre-wrap">{res.message}</pre>
                                </div>
                              ) : (
                                <>
                                  <div>
                                    <div className="text-[10px] text-slate-500 mb-1 uppercase">Your Output (Stdout)</div>
                                    <pre className="text-xs text-slate-300 bg-black/40 p-2 rounded whitespace-pre-wrap">{res.actual || '(no output)'}</pre>
                                  </div>
                                  <div>
                                    <div className="text-[10px] text-slate-500 mb-1 uppercase">Expected Output</div>
                                    <pre className="text-xs text-slate-300 bg-black/40 p-2 rounded whitespace-pre-wrap">{res.expected}</pre>
                                  </div>
                                </>
                              )}
                            </div>
                          </>
                        )}
                      </div>
                    ))
                  ) : (
                    <pre className="font-mono text-sm whitespace-pre-wrap text-slate-300">
                      {String(output)}
                    </pre>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
