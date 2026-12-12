import React, { useState, useEffect, useRef } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  User,
  Mail,
  Shield,
  ArrowRight,
  ArrowLeft,
  Home,
  Briefcase,
  KeyRound,
  CheckCircle2,
  Clock,
  RefreshCw,
} from 'lucide-react';
import GlassCard from '../components/GlassCard';
import PasswordInput from '../components/PasswordInput';
import FormMessage from '../components/FormMessage';
import { authService } from '../services/authService';

export default function Register({ onRegisterSuccess }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  // 3-Step Flow: 1 = Signup (Name + Email), 2 = Check Email / 6-Box OTP Fallback, 3 = Complete Registration
  const [step, setStep] = useState(1);

  const [formData, setFormData] = useState({
    fullName: '',
    email: '',
    occupation: '',
    securityPin: '',
    password: '',
    confirmPassword: '',
    agreeTerms: false,
  });

  const [errors, setErrors] = useState({});
  const [statusMessage, setStatusMessage] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Verification State
  const [isEmailVerified, setIsEmailVerified] = useState(false);
  const [verificationProof, setVerificationProof] = useState('');
  const [showOtpFallback, setShowOtpFallback] = useState(false);
  const [otpDigits, setOtpDigits] = useState(['', '', '', '', '', '']);
  const otpRefs = useRef([]);

  const [isSendingOtp, setIsSendingOtp] = useState(false);
  const [isVerifyingOtp, setIsVerifyingOtp] = useState(false);
  const [isCheckingLinkToken, setIsCheckingLinkToken] = useState(false);
  const [otpAttemptsRemaining, setOtpAttemptsRemaining] = useState(3);
  const [isOtpLocked, setIsOtpLocked] = useState(false);
  const [lockoutMinutes, setLockoutMinutes] = useState(20);
  const [otpCountdownSeconds, setOtpCountdownSeconds] = useState(600);
  const [isOtpExpired, setIsOtpExpired] = useState(false);

  const formatTimer = (totalSecs) => {
    const mins = Math.floor(totalSecs / 60);
    const secs = totalSecs % 60;
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  // Handle One-Click Email Verification Redirect: ?verifiedToken=... or ?verifyError=...
  useEffect(() => {
    const verifiedToken = searchParams.get('verifiedToken');
    const verifyError = searchParams.get('verifyError');

    if (verifiedToken) {
      setIsCheckingLinkToken(true);
      authService
        .verifySessionStatus(verifiedToken)
        .then((res) => {
          let pendingName = '';
          try {
            const saved = JSON.parse(sessionStorage.getItem('sv_pending_reg') || '{}');
            if (saved.email === res.email && saved.fullName) {
              pendingName = saved.fullName;
            }
          } catch (_) {}

          setFormData((prev) => ({
            ...prev,
            email: res.email,
            fullName: res.fullName || pendingName || prev.fullName,
          }));
          setVerificationProof(verifiedToken);
          setIsEmailVerified(true);
          setStep(3);
          setErrors({});
          setStatusMessage({
            type: 'success',
            message: 'Email verified automatically! Complete your account details below.',
          });
          window.history.replaceState(null, '', '/register');
        })
        .catch((err) => {
          setStatusMessage({
            type: 'error',
            message: err.message || 'Verification link expired or already used. Please request a new one.',
          });
          setStep(1);
          window.history.replaceState(null, '', '/register');
        })
        .finally(() => setIsCheckingLinkToken(false));
      return;
    }

    if (verifyError) {
      setStatusMessage({
        type: 'error',
        message:
          verifyError === 'expired'
            ? 'Your verification link has expired or was already used. Please verify your email again.'
            : 'Invalid verification link. Please try verifying your email again.',
      });
      setStep(1);
      window.history.replaceState(null, '', '/register');
    }
  }, [searchParams]);

  // Countdown timer on Step 2
  useEffect(() => {
    if (step !== 2 || isEmailVerified || isOtpExpired) return;
    const timer = setInterval(() => {
      setOtpCountdownSeconds((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setIsOtpExpired(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [step, isEmailVerified, isOtpExpired]);

  const handleChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === 'checkbox' ? checked : value,
    }));
    if (errors[name]) {
      setErrors((prev) => ({ ...prev, [name]: '' }));
    }
  };

  // Step 1: Send Verification Email (One-Click Link + 6-Digit OTP)
  const handleSendVerification = async (e) => {
    if (e) e.preventDefault();
    setStatusMessage(null);

    const newErrors = {};
    const cleanName = formData.fullName.trim();
    const cleanEmail = formData.email.trim().toLowerCase();

    if (!cleanName || cleanName.length < 2) {
      newErrors.fullName = 'Full name must be at least 2 characters.';
    }
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      newErrors.email = 'Please enter a valid email address.';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setIsSendingOtp(true);
    try {
      const res = await authService.sendEmailOtp(cleanEmail, cleanName);
      try {
        sessionStorage.setItem('sv_pending_reg', JSON.stringify({ fullName: cleanName, email: cleanEmail }));
      } catch (_) {}

      setOtpDigits(['', '', '', '', '', '']);
      setShowOtpFallback(false);
      setIsOtpExpired(false);
      setOtpCountdownSeconds(600);
      setOtpAttemptsRemaining(res.attemptsRemaining ?? 3);
      setStep(2);
      setStatusMessage({
        type: 'success',
        message: `Verification email sent to ${cleanEmail}. Check your email to complete the remaining process.`,
      });
    } catch (err) {
      if (err.locked) {
        setIsOtpLocked(true);
        setLockoutMinutes(err.minutesRemaining || 20);
      }
      setStatusMessage({
        type: 'error',
        message: err.message || 'Failed to send verification email.',
      });
    } finally {
      setIsSendingOtp(false);
    }
  };

  // Step 2: 6-Box OTP Input Handlers
  const handleOtpDigitChange = (index, value) => {
    const digitsOnly = value.replace(/\D/g, '');
    if (digitsOnly.length > 1) {
      // Browser/OS autofill or paste across boxes
      const next = ['', '', '', '', '', ''];
      digitsOnly
        .slice(0, 6)
        .split('')
        .forEach((d, i) => {
          next[i] = d;
        });
      setOtpDigits(next);
      const focusIdx = Math.min(digitsOnly.length, 5);
      otpRefs.current[focusIdx]?.focus();
      return;
    }

    const next = [...otpDigits];
    next[index] = digitsOnly;
    setOtpDigits(next);
    if (digitsOnly && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
  };

  const handleOtpKeyDown = (index, e) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e) => {
    const pasted = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6);
    if (pasted.length > 0) {
      e.preventDefault();
      const next = ['', '', '', '', '', ''];
      pasted.split('').forEach((d, i) => {
        next[i] = d;
      });
      setOtpDigits(next);
      otpRefs.current[Math.min(pasted.length, 5)]?.focus();
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    setStatusMessage(null);
    const code = otpDigits.join('');
    if (!/^\d{6}$/.test(code)) {
      setStatusMessage({ type: 'error', message: 'Please enter the complete 6-digit OTP code.' });
      return;
    }

    setIsVerifyingOtp(true);
    try {
      const cleanEmail = formData.email.trim().toLowerCase();
      const res = await authService.verifyEmailOtp(cleanEmail, code);
      setIsEmailVerified(true);
      setVerificationProof(res.verificationProof);
      if (res.fullName) {
        setFormData((prev) => ({ ...prev, fullName: res.fullName }));
      }
      setStep(3);
      setErrors({});
      setStatusMessage({
        type: 'success',
        message: 'Email verified! Complete your account setup below.',
      });
    } catch (err) {
      setStatusMessage({
        type: 'error',
        message: err.message || 'Invalid or expired 6-digit OTP.',
      });
    } finally {
      setIsVerifyingOtp(false);
    }
  };

  // Step 3: Complete Registration
  const handleCreateAccount = async (e) => {
    e.preventDefault();
    setStatusMessage(null);

    const newErrors = {};
    if (!isEmailVerified || !verificationProof) {
      setStatusMessage({ type: 'error', message: 'Please verify your email address first.' });
      setStep(1);
      return;
    }
    if (!formData.occupation) {
      newErrors.occupation = 'Please select your occupation.';
    }
    if (!/^\d{4}$/.test(formData.securityPin.trim())) {
      newErrors.securityPin = 'Security PIN must be exactly 4 digits (0-9).';
    }
    if (!formData.password || formData.password.length < 8) {
      newErrors.password = 'Password must be at least 8 characters.';
    }
    if (formData.password !== formData.confirmPassword) {
      newErrors.confirmPassword = 'Passwords do not match.';
    }
    if (!formData.agreeTerms) {
      newErrors.agreeTerms = 'You must agree to the Terms of Service and Privacy Policy.';
    }

    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await authService.register({
        fullName: formData.fullName.trim(),
        email: formData.email.trim().toLowerCase(),
        password: formData.password,
        occupation: formData.occupation,
        securityPin: formData.securityPin.trim(),
        verificationProof,
      });

      try {
        sessionStorage.removeItem('sv_pending_reg');
      } catch (_) {}

      if (result.success) {
        if (onRegisterSuccess && result.user) {
          onRegisterSuccess(result.user);
        }
        setStatusMessage({
          type: 'success',
          message: 'Account created! Redirecting to your DocQevrilo Vault...',
        });
        setTimeout(() => navigate('/vault'), 600);
      }
    } catch (err) {
      setStatusMessage({
        type: 'error',
        message: err.message || 'Unable to create account. Please try again.',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="sv-page-wrapper">
      <div className="sv-auth-container">
        <Link to="/" className="sv-auth-back-link" title="Return to DocQevrilo Home">
          <ArrowLeft size={16} className="sv-back-arrow" />
          <span>Back to Home</span>
        </Link>

        <GlassCard highlightCrimson className="sv-auth-card">
          <div className="sv-auth-header">
            <div className="sv-auth-badge" aria-hidden="true">
              <Shield size={24} />
            </div>
            <h1 className="sv-auth-title">Create your secure space</h1>
            <p className="sv-auth-subtitle">
              {step === 1 && 'Enter your name and email address to verify your account.'}
              {step === 2 && !showOtpFallback && 'Check your email to complete the remaining registration process.'}
              {step === 2 && showOtpFallback && 'Enter the 6-digit verification code from your email.'}
              {step === 3 && 'Complete your account details to finish creating your vault.'}
            </p>
          </div>

          {isCheckingLinkToken && (
            <div className="p-4 rounded-xl bg-zinc-900/70 border border-zinc-800 text-center text-xs text-zinc-300 mb-4">
              Verifying your email link with DocQevrilo...
            </div>
          )}

          {statusMessage && (
            <FormMessage type={statusMessage.type} message={statusMessage.message} />
          )}

          {/* STEP 1: SIGNUP (ONLY FULL NAME + EMAIL + VERIFY EMAIL) */}
          {step === 1 && (
            <form onSubmit={handleSendVerification} className="sv-form" noValidate>
              <div className="sv-form-group">
                <label className="sv-label" htmlFor="fullName">
                  <span>Full name</span>
                </label>
                <div className="sv-input-wrapper">
                  <User size={18} className="sv-input-icon" aria-hidden="true" />
                  <input
                    id="fullName"
                    type="text"
                    name="fullName"
                    value={formData.fullName}
                    onChange={handleChange}
                    placeholder="Enter your full name"
                    className={`sv-input ${errors.fullName ? 'error' : ''}`}
                    autoComplete="name"
                  />
                </div>
                {errors.fullName && <span className="sv-field-error">{errors.fullName}</span>}
              </div>

              <div className="sv-form-group">
                <label className="sv-label" htmlFor="email">
                  <span>Email address</span>
                </label>
                <div className="sv-input-wrapper">
                  <Mail size={18} className="sv-input-icon" aria-hidden="true" />
                  <input
                    id="email"
                    type="email"
                    name="email"
                    value={formData.email}
                    onChange={handleChange}
                    placeholder="you@example.com"
                    className={`sv-input ${errors.email ? 'error' : ''}`}
                    autoComplete="email"
                  />
                </div>
                {errors.email && <span className="sv-field-error">{errors.email}</span>}
              </div>

              <button
                type="submit"
                disabled={isSendingOtp || isOtpLocked}
                className="sv-btn-primary"
              >
                {isSendingOtp ? (
                  <span className="sv-spinner" />
                ) : (
                  <>
                    <span>{isOtpLocked ? `Locked (${lockoutMinutes}m)` : 'Verify Email'}</span>
                    <ArrowRight size={18} />
                  </>
                )}
              </button>
            </form>
          )}

          {/* STEP 2: CHECK EMAIL TO COMPLETE REMAINING PROCESS (OTP FALLBACK OPTIONAL) */}
          {step === 2 && !showOtpFallback && (
            <div className="space-y-4">
              <div className="p-5 rounded-xl bg-zinc-950/90 border border-zinc-800 space-y-3 text-center">
                <div className="w-11 h-11 rounded-xl bg-[#E11D2E]/15 border border-[#E11D2E]/40 text-[#E11D2E] flex items-center justify-center mx-auto">
                  <Mail size={20} />
                </div>
                <div className="text-sm font-bold text-white">
                  Complete verification from your email
                </div>
                <p className="text-xs text-zinc-400 leading-relaxed">
                  We sent a verification email to <strong className="text-white">{formData.email}</strong>.
                  Open your inbox and click <strong className="text-white">Verify Email</strong> to automatically continue to the next step.
                </p>
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-900 border border-zinc-800 text-[11px] font-mono text-amber-400">
                  <Clock size={12} />
                  <span>Link expires in {formatTimer(otpCountdownSeconds)}</span>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setStep(1);
                    setStatusMessage(null);
                  }}
                  className="text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeft size={13} /> Change Email
                </button>
                <button
                  type="button"
                  disabled={isSendingOtp || isOtpLocked}
                  onClick={() => handleSendVerification()}
                  className="text-[#E11D2E] hover:text-red-400 font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={12} /> Resend Email ({otpAttemptsRemaining} left)
                </button>
              </div>

              <div className="pt-2 border-t border-zinc-800/70 text-center">
                <button
                  type="button"
                  onClick={() => {
                    setShowOtpFallback(true);
                    setTimeout(() => otpRefs.current[0]?.focus(), 80);
                  }}
                  className="text-xs text-zinc-400 hover:text-white underline underline-offset-4 cursor-pointer"
                >
                  Use 6-digit OTP code instead
                </button>
              </div>
            </div>
          )}

          {step === 2 && showOtpFallback && (
            <form onSubmit={handleVerifyOtp} className="space-y-4" noValidate>
              <div className="space-y-2">
                <label className="sv-label block text-center">
                  Enter the 6-digit OTP sent to {formData.email}
                </label>
                <div className="grid grid-cols-6 gap-2" onPaste={handleOtpPaste}>
                  {otpDigits.map((digit, idx) => (
                    <input
                      key={idx}
                      ref={(el) => (otpRefs.current[idx] = el)}
                      type="text"
                      inputMode="numeric"
                      autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                      maxLength={idx === 0 ? 6 : 1}
                      value={digit}
                      onChange={(e) => handleOtpDigitChange(idx, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                      aria-label={`OTP digit ${idx + 1}`}
                      className="h-12 text-center font-mono text-lg font-bold rounded-xl bg-zinc-950 border border-zinc-700 focus:border-[#E11D2E] focus:outline-none text-white"
                    />
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={isVerifyingOtp || isOtpExpired}
                className="sv-btn-primary"
              >
                {isVerifyingOtp ? (
                  <span className="sv-spinner" />
                ) : (
                  <>
                    <span>Verify OTP &amp; Continue</span>
                    <ArrowRight size={18} />
                  </>
                )}
              </button>

              <div className="flex items-center justify-between text-xs pt-1">
                <button
                  type="button"
                  onClick={() => setShowOtpFallback(false)}
                  className="text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeft size={13} /> Back to Email Link
                </button>
                <button
                  type="button"
                  disabled={isSendingOtp || isOtpLocked}
                  onClick={() => handleSendVerification()}
                  className="text-[#E11D2E] hover:text-red-400 font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw size={12} /> Resend Email ({otpAttemptsRemaining} left)
                </button>
              </div>
            </form>
          )}

          {/* STEP 3: COMPLETE REGISTRATION */}
          {step === 3 && (
            <form onSubmit={handleCreateAccount} className="sv-auth-form" noValidate>
              <div className="p-3 rounded-xl bg-emerald-950/25 border border-emerald-700/40 flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                  <div className="truncate">
                    <div className="font-semibold text-white truncate">{formData.fullName}</div>
                    <div className="text-emerald-300 truncate">{formData.email}</div>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded bg-emerald-900/50 text-emerald-300 font-semibold shrink-0">
                  Verified
                </span>
              </div>

              <div className="sv-form-group">
                <label className="sv-form-label" htmlFor="occupation">
                  Occupation
                </label>
                <div className="sv-input-wrapper">
                  <span className="sv-input-icon">
                    <Briefcase size={18} />
                  </span>
                  <select
                    id="occupation"
                    name="occupation"
                    value={formData.occupation}
                    onChange={handleChange}
                    className={`sv-input ${errors.occupation ? 'error' : ''}`}
                  >
                    <option value="">Select your occupation...</option>
                    <option value="Software Engineer">Software Engineer / Developer</option>
                    <option value="Student">Student / Researcher</option>
                    <option value="Legal / Compliance">Legal / Compliance</option>
                    <option value="Finance / Accounting">Finance / Accounting</option>
                    <option value="Healthcare">Healthcare</option>
                    <option value="Business / Executive">Business / Executive</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                {errors.occupation && <span className="sv-field-error">{errors.occupation}</span>}
              </div>

              <div className="sv-form-group">
                <label className="sv-form-label" htmlFor="securityPin">
                  4-Digit Security PIN
                </label>
                <div className="sv-input-wrapper">
                  <span className="sv-input-icon">
                    <KeyRound size={18} />
                  </span>
                  <input
                    id="securityPin"
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    name="securityPin"
                    value={formData.securityPin}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        securityPin: e.target.value.replace(/\D/g, '').slice(0, 4),
                      }))
                    }
                    placeholder="e.g. 5824"
                    className={`sv-input ${errors.securityPin ? 'error' : ''}`}
                  />
                </div>
                {errors.securityPin && <span className="sv-field-error">{errors.securityPin}</span>}
              </div>

              <div className="sv-form-group">
                <label className="sv-form-label" htmlFor="password">
                  Password
                </label>
                <PasswordInput
                  id="password"
                  name="password"
                  value={formData.password}
                  onChange={handleChange}
                  placeholder="Minimum 8 characters"
                  error={errors.password}
                  autoComplete="new-password"
                />
                {errors.password && <span className="sv-field-error">{errors.password}</span>}
              </div>

              <div className="sv-form-group">
                <label className="sv-form-label" htmlFor="confirmPassword">
                  Confirm password
                </label>
                <PasswordInput
                  id="confirmPassword"
                  name="confirmPassword"
                  value={formData.confirmPassword}
                  onChange={handleChange}
                  placeholder="Re-enter password"
                  error={errors.confirmPassword}
                  autoComplete="new-password"
                />
                {errors.confirmPassword && (
                  <span className="sv-field-error">{errors.confirmPassword}</span>
                )}
              </div>

              <div className="sv-form-group">
                <label className="flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    name="agreeTerms"
                    checked={formData.agreeTerms}
                    onChange={handleChange}
                    className="mt-0.5 accent-[#E11D2E]"
                  />
                  <span>
                    I agree to the{' '}
                    <Link to="/terms" className="text-[#E11D2E] hover:underline">
                      Terms of Service
                    </Link>{' '}
                    and{' '}
                    <Link to="/privacy" className="text-[#E11D2E] hover:underline">
                      Privacy Policy
                    </Link>
                    .
                  </span>
                </label>
                {errors.agreeTerms && <span className="sv-field-error">{errors.agreeTerms}</span>}
              </div>

              <button type="submit" disabled={isSubmitting} className="sv-btn-primary">
                {isSubmitting ? (
                  <span className="sv-spinner" />
                ) : (
                  <>
                    <span>Create Account</span>
                    <ArrowRight size={18} />
                  </>
                )}
              </button>
            </form>
          )}

          <div className="sv-auth-footer-link">
            Already have an account?{' '}
            <Link to="/login" className="sv-link-accent">
              Sign in
            </Link>
          </div>

          <div style={{ marginTop: '1.25rem', textAlign: 'center', borderTop: '1px solid rgba(255, 255, 255, 0.06)', paddingTop: '1rem' }}>
            <Link to="/" className="sv-auth-home-return-link" title="Return to DocQevrilo Home">
              <Home size={14} className="text-[#E11D2E]" />
              <span>Return to Home Page</span>
            </Link>
          </div>
        </GlassCard>
      </div>
    </div>
  );
}
