import { mapRegisterErrorMessage } from '../utils/registerErrorMessage';
import FormSteps from '../components/FormSteps';
import { authReturnPath } from '../utils/internalPath';
import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import api from '../services/api';
import { LEGAL_VERSION } from '../config/legalPolicy';
import AuthContext from '../context/AuthContext';
import { useNavigate, Navigate, useLocation, Link } from 'react-router-dom';
import { ArrowLeftIcon, ArrowPathIcon, CheckCircleIcon, CheckIcon, ChevronDownIcon, EyeIcon, EyeSlashIcon } from '@heroicons/react/24/outline';
import { useAppSettings } from '../context/AppSettingsContext';
import { useToast } from '../context/ToastContext';
import AuthSuccessCard from '../components/auth/AuthSuccessCard';
import CommerceAuthPanel from '../components/auth/CommerceAuthPanel';
import GoogleAuthButton from '../components/auth/GoogleAuthButton';
import AppleAuthButton from '../components/auth/AppleAuthButton';
import { signInWithApple, signInWithGoogle } from '../services/providerAuth';
import { resolveAuthProviderAvailability } from '../utils/authProviderAvailability';
import { storage } from '../utils/storage';
import { REFERRAL_CODE_STORAGE_KEY } from './ReferralLanding';
import { useCountry } from '../context/CountryContext';
import { capitalizeName } from '../utils/nameFormatting';
import { captureMonitoring } from '../services/productMonitoring';

const SLOW_NETWORK_MS = 8000;

// The User model stores a single `name` field; provider (Google/Apple)
// profiles only give a full name, so split it best-effort into first/last
// for the two-field form.
const splitName = (fullName = '') => {
  const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return { firstName: '', lastName: '' };
  return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
};

const getPasswordChecks = (password = '') => {
  const value = String(password || '');
  return {
    minLength: value.length >= 8,
    withinLimit: new TextEncoder().encode(value).length <= 72,
    hasUppercase: /[A-Z]/.test(value),
    hasNumber: /\d/.test(value),
    hasSymbol: /[^A-Za-z0-9]/.test(value)
  };
};

const strengthLabelOf = (score) => {
  if (score <= 1) return { label: 'Faible', color: 'bg-red-500' };
  if (score === 2) return { label: 'Moyen', color: 'bg-amber-500' };
  if (score === 3) return { label: 'Bon', color: 'bg-blue-500' };
  return { label: 'Fort', color: 'bg-emerald-500' };
};

export default function Register() {
  const { user, login } = useContext(AuthContext);
  const { showToast } = useToast();
  const { language, runtime } = useAppSettings();
  const { country: selectedCountry, countries: availableCountries, changeCountry } = useCountry();
  const nav = useNavigate();
  const location = useLocation();
  const from = authReturnPath(location.state);
  const initialProviderAuth = location.state?.providerAuth || null;
  const isFrench = String(language || 'fr')
    .toLowerCase()
    .startsWith('fr');
  const authAvailability = useMemo(() => resolveAuthProviderAvailability(runtime), [runtime]);
  const hasProviderRegistration = authAvailability.google.registration || authAvailability.apple.registration;
  const hasRegistration = authAvailability.email.registration || hasProviderRegistration;

  const copy = {
    appBadge: 'HDMarket',
    title: isFrench ? 'Créer votre compte' : 'Create your account',
    subtitle: isFrench
      ? 'Inscrivez-vous pour acheter, vendre et suivre vos commandes facilement.'
      : 'Join HDMarket to buy, sell and manage your orders easily.',
    step1: isFrench ? 'Profil' : 'Profile',
    step2: isFrench ? 'Sécurité' : 'Security',
    firstName: isFrench ? 'Prénom' : 'First name',
    firstNamePlaceholder: isFrench ? 'Votre prénom' : 'Your first name',
    lastName: isFrench ? 'Nom' : 'Last name',
    lastNamePlaceholder: isFrench ? 'Votre nom' : 'Your last name',
    country: isFrench ? 'Pays' : 'Country',
    phone: isFrench ? 'Téléphone' : 'Phone',
    phonePlaceholder: isFrench ? '060000000' : '060000000',
    verificationTitle: isFrench ? 'Vérification de votre e-mail' : 'Email verification',
    verificationPlaceholder: isFrench ? 'Entrez le code reçu par e-mail' : 'Enter the code you received by email',
    sendCode: isFrench ? 'Recevoir le code par e-mail' : 'Send email code',
    sendingCode: isFrench ? 'Envoi...' : 'Sending...',
    resendCode: isFrench ? 'Renvoyer' : 'Resend',
    verifyCode: isFrench ? 'Vérifier le code' : 'Verify code',
    verifyingCode: isFrench ? 'Vérification...' : 'Verifying...',
    codeSentMessage: isFrench
      ? 'Code envoyé par e-mail. Vérifiez votre boîte de réception et les indésirables.'
      : 'Code sent by email. Check your inbox and spam folder.',
    emailVerifiedMessage: isFrench ? 'Adresse e-mail vérifiée.' : 'Email address verified.',
    emailNotVerifiedError: isFrench
      ? 'Veuillez vérifier votre adresse e-mail avant de continuer.'
      : 'Please verify your email address before continuing.',
    continueStep2: isFrench ? 'Continuer' : 'Continue',
    password: isFrench ? 'Mot de passe' : 'Password',
    passwordPlaceholder: isFrench ? 'Mot de passe' : 'Password',
    confirmPassword: isFrench ? 'Confirmer le mot de passe' : 'Confirm password',
    confirmPasswordPlaceholder: isFrench ? 'Confirmer le mot de passe' : 'Confirm password',
    passwordStrength: isFrench ? 'Force du mot de passe' : 'Password strength',
    ruleLength: isFrench ? 'Au moins 8 caractères' : 'At least 8 characters',
    ruleUpper: isFrench ? 'Une lettre majuscule' : 'Uppercase letter',
    ruleNumber: isFrench ? 'Un chiffre' : 'Number',
    ruleSymbol: isFrench ? 'Un symbole (optionnel)' : 'Symbol (optional)',
    address: isFrench ? 'Adresse de livraison' : 'Delivery address',
    addressPlaceholder: isFrench ? 'Quartier, avenue, repère proche…' : 'Neighbourhood, street, nearby landmark…',
    city: isFrench ? 'Ville' : 'City',
    chooseCity: isFrench ? 'Choisir la ville' : 'Choose city',
    commune: isFrench ? 'Commune' : 'Commune',
    chooseCommune: isFrench ? 'Choisir la commune' : 'Choose commune',
    chooseCityFirst: isFrench ? "Choisir la ville d'abord" : 'Choose city first',
    gender: isFrench ? 'Genre' : 'Gender',
    male: isFrench ? 'Homme' : 'Male',
    female: isFrench ? 'Femme' : 'Female',
    termsLead: isFrench ? "J'accepte les" : 'I agree to the',
    terms: isFrench ? "conditions d'utilisation" : 'terms of use',
    privacy: isFrench ? 'Politique de confidentialité' : 'Privacy Policy',
    back: isFrench ? 'Retour' : 'Back',
    createAccount: isFrench ? 'Créer mon compte' : 'Create my account',
    creatingAccount: isFrench ? 'Création...' : 'Creating...',
    slowNetwork: isFrench ? 'Création du compte en cours, merci de patienter.' : 'Account creation in progress, please wait.',
    haveAccount: isFrench ? 'Vous avez déjà un compte ?' : 'Already have an account?',
    signIn: isFrench ? 'Se connecter' : 'Sign in',
    google: 'Google',
    apple: 'Apple',
    divider: isFrench ? 'ou' : 'or',
    googleConnected: isFrench ? 'Compte Google vérifié' : 'Google account verified',
    appleConnected: isFrench ? 'Compte Apple vérifié' : 'Apple account verified',
    nextStepError: isFrench
      ? 'Renseignez votre prénom, nom, téléphone et vérifiez votre e-mail pour continuer.'
      : 'Enter your first name, last name, phone and verify your email to continue.',
    cityGenderRequired: isFrench
      ? 'Veuillez sélectionner votre ville et votre genre.'
      : 'Please select your city and gender.',
    communeRequired: isFrench ? 'Veuillez sélectionner votre commune.' : 'Please select your commune.',
    addressRequired: isFrench ? 'Veuillez renseigner votre adresse complète.' : 'Please enter your full address.',
    passwordsMismatch: isFrench ? 'Les mots de passe ne correspondent pas.' : 'Passwords do not match.',
    passwordRulesError: isFrench
      ? 'Le mot de passe ne respecte pas les règles minimales.'
      : 'Password does not meet minimum requirements.',
    termsRequired: isFrench
      ? 'Vous devez accepter les Conditions et la Politique de confidentialité.'
      : 'You must accept the Terms and Privacy Policy.',
    successTitle: isFrench ? 'Compte créé avec succès' : 'Account created successfully',
    successDescription: isFrench
      ? 'Votre compte est prêt. Commençons.'
      : "Your account is ready. Let's get started.",
    successStatus: isFrench ? 'Préparation de votre espace...' : 'Preparing your workspace...',
    welcomeToast: isFrench
      ? '🎉 Bienvenue sur HDMarket ! Votre compte a été créé avec succès.'
      : '🎉 Welcome to HDMarket! Your account has been created successfully.',
    goDashboard: isFrench ? 'Aller au tableau de bord' : 'Go to Dashboard',
    completeProfile: isFrench ? 'Compléter mon profil' : 'Complete Profile'
  };

  const [step, setStep] = useState(1);
  const initialProviderName = splitName(initialProviderAuth?.profile?.name);
  const [form, setForm] = useState({
    firstName: initialProviderName.firstName,
    lastName: initialProviderName.lastName,
    email: initialProviderAuth?.profile?.email || '',
    password: '',
    confirmPassword: '',
    phone: '',
    accountType: 'person',
    country: selectedCountry?.name || 'République du Congo'
  });
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [providerLoading, setProviderLoading] = useState('');
  const [providerAuth, setProviderAuth] = useState(initialProviderAuth);
  const [slowNetwork, setSlowNetwork] = useState(false);
  const [verificationCode, setVerificationCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [codeSending, setCodeSending] = useState(false);
  const [codeVerifying, setCodeVerifying] = useState(false);
  const [proof, setProof] = useState(null);
  const normalizedEmail = form.email.trim().toLowerCase();
  const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail);
  const emailVerified = Boolean(proof && proof.email === normalizedEmail &&
    proof.country === (selectedCountry?.id || selectedCountry?._id));
  const [codeMessage, setCodeMessage] = useState('');
  const [codeError, setCodeError] = useState('');
  const [formError, setFormError] = useState('');
  const [referralCode, setReferralCode] = useState('');
  const [countrySwitching, setCountrySwitching] = useState(false);

  useEffect(() => {
    if (!selectedCountry?.name) return;
    setForm((previous) => ({ ...previous, country: selectedCountry.name }));
  }, [selectedCountry?.name]);

  // Ignore responses for an earlier email/country, including after navigation.
  const otpAttempt = useRef(0);
  useEffect(() => {
    setProof(null);
    setCodeSent(false);
    setVerificationCode('');
    setCodeError('');
    setCodeMessage('');
    setResendIn(0);
    setCodeSending(false);
    setCodeVerifying(false);
    lastOtpAttemptRef.current = '';
    return () => { otpAttempt.current += 1; };
  }, [normalizedEmail, selectedCountry?.id, selectedCountry?._id]);

  useEffect(() => {
    storage.get(REFERRAL_CODE_STORAGE_KEY).then((value) => {
      if (value) setReferralCode(String(value));
    });
  }, []);
  const [successPayload, setSuccessPayload] = useState(null);
  const [finalizing, setFinalizing] = useState(false);
  const [sessionFailed, setSessionFailed] = useState(false);

  const nameRef = useRef(null);
  const lastNameRef = useRef(null);
  const phoneRef = useRef(null);
  const emailRef = useRef(null);
  const passwordRef = useRef(null);
  const confirmRef = useRef(null);
  const slowNetworkTimerRef = useRef(null);
  const successRedirectTimerRef = useRef(null);
  const otpRefs = useRef([]);
  const lastOtpAttemptRef = useRef('');

  useEffect(() => {
    if (step === 2 && !providerAuth) passwordRef.current?.focus();
  }, [step, providerAuth]);

  useEffect(() => {
    return () => {
      if (slowNetworkTimerRef.current) clearTimeout(slowNetworkTimerRef.current);
      if (successRedirectTimerRef.current) clearTimeout(successRedirectTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (resendIn <= 0) return undefined;
    const timer = window.setInterval(() => {
      setResendIn((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [resendIn]);

  useEffect(() => {
    if (providerAuth && !authAvailability[providerAuth.provider]?.registration) {
      setProviderAuth(null);
      setFormError(isFrench ? 'Cette méthode de création de compte est désactivée.' : 'This account creation method is disabled.');
    }
  }, [authAvailability, isFrench, providerAuth]);

  const passwordChecks = useMemo(() => getPasswordChecks(form.password), [form.password]);
  const passwordScore = [
    passwordChecks.minLength,
    passwordChecks.hasUppercase,
    passwordChecks.hasNumber,
    passwordChecks.hasSymbol
  ].filter(Boolean).length;
  const passwordStrength = strengthLabelOf(passwordScore);
  const passwordStrengthLabel = {
    Faible: isFrench ? 'Faible' : 'Weak',
    Moyen: isFrench ? 'Moyen' : 'Medium',
    Bon: isFrench ? 'Bon' : 'Good',
    Fort: isFrench ? 'Fort' : 'Strong'
  }[passwordStrength.label] || passwordStrength.label;

  // Social signups authenticate through their provider. Password signups
  // must prove ownership of the email, not of the contact phone number.
  const canGoToStep2 = Boolean(
    form.firstName.trim() && form.lastName.trim() && form.phone.trim() && (providerAuth || emailVerified)
  );
  const canSubmit = Boolean(
    form.firstName.trim() &&
      form.lastName.trim() &&
      form.phone.trim() &&
      (providerAuth || emailVerified) &&
      (providerAuth ||
        (form.password &&
          form.confirmPassword &&
          form.password === form.confirmPassword &&
          passwordChecks.withinLimit &&
          passwordChecks.minLength &&
          passwordChecks.hasUppercase &&
          passwordChecks.hasNumber)) &&
      acceptedTerms &&
      !loading
  );

  const completeRegistration = async (target = from) => {
    if (!successPayload || finalizing) return;
    setFinalizing(true);
    try {
      await login(successPayload);
      nav(target, { replace: true });
    } catch {
      clearTimeout(successRedirectTimerRef.current);
      setSessionFailed(true);
    } finally {
      setFinalizing(false);
    }
  };

  useEffect(() => {
    if (!successPayload) return;
    successRedirectTimerRef.current = setTimeout(() => {
      completeRegistration(from);
    }, 1800);
    return () => {
      if (successRedirectTimerRef.current) clearTimeout(successRedirectTimerRef.current);
    };
  }, [successPayload]); // eslint-disable-line react-hooks/exhaustive-deps

  const sendEmailOtp = async () => {
    if (!authAvailability.email.registration || providerAuth) return;
    if (!validEmail || codeSending || codeVerifying || resendIn > 0) return;
    const attempt = otpAttempt.current;
    setCodeSending(true);
    setCodeError('');
    setCodeMessage('');
    setFormError('');
    try {
      // silentGlobalError: this step already shows its own inline message
      // below — without it, a backend failure also raises the raw internal
      // error text as a global toast (e.g. leaking unconfigured env names).
      await api.post('/auth/register/send-code', { email: normalizedEmail }, { silentGlobalError: true });
      if (attempt !== otpAttempt.current) return;
      setCodeSent(true);
      setVerificationCode('');
      setResendIn(30);
      lastOtpAttemptRef.current = '';
      setProof(null);
      setCodeMessage(copy.codeSentMessage);
    } catch (requestError) {
      if (attempt === otpAttempt.current) setCodeError(mapRegisterErrorMessage(requestError, isFrench));
    } finally {
      if (attempt === otpAttempt.current) setCodeSending(false);
    }
  };

  const verifyEmailOtp = async () => {
    if (verificationCode.length !== 6 || codeVerifying || emailVerified) return;
    if (lastOtpAttemptRef.current === verificationCode) return;
    const attempt = otpAttempt.current;
    lastOtpAttemptRef.current = verificationCode;
    setCodeVerifying(true);
    setCodeError('');
    setCodeMessage('');
    try {
      const { data } = await api.post(
        '/auth/register/verify-code',
        { email: normalizedEmail, verificationCode },
        { silentGlobalError: true }
      );
      if (attempt !== otpAttempt.current) return;
      if (!data?.registrationProof) throw new Error('Missing registration proof');
      setProof({ token: data.registrationProof, email: normalizedEmail, country: selectedCountry?.id || selectedCountry?._id });
      setCodeMessage(copy.emailVerifiedMessage);
    } catch (requestError) {
      if (attempt !== otpAttempt.current) return;
      setProof(null);
      lastOtpAttemptRef.current = '';
      setCodeError(mapRegisterErrorMessage(requestError, isFrench));
    } finally {
      if (attempt === otpAttempt.current) setCodeVerifying(false);
    }
  };

  useEffect(() => {
    if (!codeSent || emailVerified || verificationCode.length !== 6) return;
    verifyEmailOtp();
  }, [codeSent, emailVerified, verificationCode]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateOtpDigit = (index, value) => {
    const input = String(value || '').replace(/\D/g, '');
    if (input.length === 6) {
      setVerificationCode(input);
      setCodeError('');
      otpRefs.current[5]?.focus();
      return;
    }
    const digit = input.slice(-1);
    const digits = verificationCode.padEnd(6, ' ').slice(0, 6).split('');
    digits[index] = digit || ' ';
    const nextCode = digits.join('').replace(/\s/g, '').slice(0, 6);
    setVerificationCode(nextCode);
    setCodeError('');
    if (digit && index < 5) otpRefs.current[index + 1]?.focus();
  };

  const handleOtpKeyDown = (index, event) => {
    if (event.key !== 'Backspace') return;
    const digit = verificationCode[index] || '';
    if (!digit && index > 0) {
      event.preventDefault();
      const next = verificationCode.split('');
      next[index - 1] = '';
      setVerificationCode(next.join('').slice(0, 6));
      otpRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (event) => {
    const pasted = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!pasted) return;
    event.preventDefault();
    setVerificationCode(pasted);
    otpRefs.current[Math.min(5, pasted.length - 1)]?.focus();
  };

  const handleGoogleSignIn = async () => {
    if (!authAvailability.google.registration || loading || providerLoading) return;
    setFormError('');
    setProviderLoading('google');
    try {
      const idToken = await signInWithGoogle();
      const { data } = await api.post('/auth/provider/google/registration-profile', { idToken });
      const nextProviderAuth = { provider: 'google', idToken, profile: data.profile };
      setProviderAuth(nextProviderAuth);
      const { firstName, lastName } = splitName(data.profile?.name);
      setForm((previous) => ({
        ...previous,
        firstName: firstName || previous.firstName,
        lastName: lastName || previous.lastName,
        email: data.profile?.email || previous.email,
        password: '',
        confirmPassword: ''
      }));
      setVerificationCode('');
      setCodeError('');
      setCodeMessage('');
    } catch (requestError) {
      if (requestError?.code === 'auth/popup-closed-by-user') return;
      setFormError(
        isFrench
          ? 'La connexion avec Google a échoué. Veuillez réessayer.'
          : 'Google sign-in failed. Please try again.'
      );
    } finally {
      setProviderLoading('');
    }
  };

  const handleAppleSignIn = async () => {
    if (!authAvailability.apple.registration || loading || providerLoading) return;
    setFormError('');
    setProviderLoading('apple');
    try {
      const appleCredential = await signInWithApple();
      const { data } = await api.post('/auth/provider/apple/registration-profile', { idToken: appleCredential.idToken });
      const profile = {
        ...data.profile,
        name: appleCredential.profile?.name || data.profile?.name || '',
        email: appleCredential.profile?.email || data.profile?.email || ''
      };
      setProviderAuth({ provider: 'apple', idToken: appleCredential.idToken, profile });
      const { firstName, lastName } = splitName(profile.name);
      setForm((previous) => ({
        ...previous,
        firstName: firstName || previous.firstName,
        lastName: lastName || previous.lastName,
        email: profile.email || previous.email,
        password: '',
        confirmPassword: ''
      }));
      setVerificationCode('');
      setCodeError('');
      setCodeMessage('');
    } catch (requestError) {
      if (requestError?.code === 'auth/popup-closed-by-user') return;
      setFormError(
        isFrench
          ? 'La connexion avec Apple a échoué. Veuillez réessayer.'
          : 'Apple sign-in failed. Please try again.'
      );
    } finally {
      setProviderLoading('');
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    if (step !== 2 || loading || successPayload || (!providerAuth && !authAvailability.email.registration)) return;
    setFormError('');

    if (!providerAuth && form.password !== form.confirmPassword) {
      setFormError(copy.passwordsMismatch);
      return;
    }
    if (!providerAuth && !passwordChecks.withinLimit) return;
    if (!providerAuth && (!passwordChecks.minLength || !passwordChecks.hasUppercase || !passwordChecks.hasNumber)) {
      setFormError(copy.passwordRulesError);
      return;
    }
    if (!acceptedTerms) {
      setFormError(copy.termsRequired);
      return;
    }

    setLoading(true);
    setSlowNetwork(false);
    if (slowNetworkTimerRef.current) clearTimeout(slowNetworkTimerRef.current);
    slowNetworkTimerRef.current = setTimeout(() => setSlowNetwork(true), SLOW_NETWORK_MS);

    const fullName = capitalizeName(`${form.firstName.trim()} ${form.lastName.trim()}`);

    try {
      if (providerAuth) {
        const { data } = await api.post(
          `/auth/provider/${providerAuth.provider}/register`,
          {
            idToken: providerAuth.idToken,
            name: fullName,
            phone: form.phone,
            acceptedLegalTerms: true,
            legalVersion: LEGAL_VERSION,
            referralCode,
            countryId: selectedCountry?.id || selectedCountry?._id
          },
          // This step shows its own inline error banner below — don't also
          // surface the raw backend message as a floating global toast.
          { silentGlobalError: true }
        );
        setSuccessPayload(data || null);
        showToast(copy.welcomeToast, { variant: 'success' });
        if (referralCode) storage.remove(REFERRAL_CODE_STORAGE_KEY);
        return;
      }

      if (!emailVerified) {
        setFormError(copy.emailNotVerifiedError);
        return;
      }

      const payload = new FormData();
      payload.append('name', fullName);
      payload.append('email', normalizedEmail);
      payload.append('password', form.password);
      if (emailVerified) payload.append('registrationProof', proof.token);
      payload.append('phone', form.phone);
      payload.append('accountType', form.accountType || 'person');
      payload.append('country', form.country || 'République du Congo');
      payload.append('countryId', selectedCountry?.id || selectedCountry?._id || '');
      payload.append('acceptedLegalTerms', 'true');
      payload.append('legalVersion', LEGAL_VERSION);
      if (referralCode) payload.append('referralCode', referralCode);

      const { data } = await api.post('/auth/register', payload, {
        headers: { 'Content-Type': 'multipart/form-data' },
        // This step shows its own inline error banner below — don't also
        // surface the raw backend message as a floating global toast.
        silentGlobalError: true
      });
      setSuccessPayload(data || null);
      captureMonitoring('signed_up', { account_type: form.accountType || 'person' });
      showToast(copy.welcomeToast, { variant: 'success' });
      if (referralCode) storage.remove(REFERRAL_CODE_STORAGE_KEY);
    } catch (requestError) {
      const code = requestError?.response?.data?.code;
      if (code === 'PHONE_ALREADY_USED') {
        setStep(1);
        setFormError(mapRegisterErrorMessage(requestError, isFrench));
        requestAnimationFrame(() => phoneRef.current?.focus());
      } else if (code === 'EMAIL_NOT_VERIFIED' || code === 'EMAIL_ALREADY_USED') {
        setResendIn(0);
        setStep(1);
        setProof(null);
        setCodeSent(false);
        setVerificationCode('');
        setCodeMessage('');
        setCodeError(code === 'EMAIL_ALREADY_USED' ? mapRegisterErrorMessage(requestError, isFrench) : (isFrench ? 'Demandez un nouveau code par e-mail pour continuer.' : 'Request a new email code to continue.'));
        requestAnimationFrame(() => emailRef.current?.focus());
      } else {
        setFormError(mapRegisterErrorMessage(requestError, isFrench));
      }
    } finally {
      if (slowNetworkTimerRef.current) clearTimeout(slowNetworkTimerRef.current);
      setLoading(false);
    }
  };

  if (user && !successPayload && !finalizing) {
    return <Navigate to={from} replace />;
  }

  const fieldClass = '!h-14 !min-h-14 !rounded-[14px] !border-0 !bg-white !px-4 !py-0 !text-base !font-medium !text-[#141210] !shadow-[inset_0_0_0_1px_#e7dfd5] outline-none placeholder:!text-[#a8a29e] focus:!bg-white focus:!shadow-[inset_0_0_0_2px_#e85d00] dark:!bg-neutral-900 dark:!text-white dark:!shadow-[inset_0_0_0_1px_#262626] dark:focus:!bg-neutral-900';
  const labelClass = 'text-[13px] font-semibold text-[#57534e] dark:text-neutral-400';
  const pickCountry = async (item) => {
    const isSame = String(item.id || item._id) === String(selectedCountry?.id || selectedCountry?._id);
    if (isSame || countrySwitching) return;
    setCountrySwitching(true);
    try {
      await changeCountry(item);
    } finally {
      setCountrySwitching(false);
    }
  };
  const goToStep2 = () => {
    if (!canGoToStep2) {
      setFormError(copy.nextStepError);
      return;
    }
    setFormError('');
    setStep(2);
  };

  return (
    <div className="min-h-[100dvh] overflow-hidden bg-[#f6f3ee] text-[#141210] dark:bg-neutral-950 dark:text-white lg:px-8 lg:py-6">
      <div className="mx-auto grid min-h-[100dvh] w-full max-w-[1120px] overflow-hidden bg-[#f6f3ee] lg:min-h-[700px] lg:grid-cols-2 lg:rounded-[22px] lg:ring-1 lg:ring-[#e7dfd5] dark:bg-neutral-950 dark:ring-neutral-800">
        <section className="hd-auth-form flex min-h-[100dvh] min-w-0 flex-col lg:min-h-[700px] lg:max-h-[calc(100dvh-3rem)]">
          {!successPayload ? (
            <>
              <header className="flex items-center gap-3 px-6 pt-[22px] lg:px-12 lg:pt-8">
                <button
                  type="button"
                  onClick={() => {
                    setFormError('');
                    if (step === 2) setStep(1);
                    else nav('/login');
                  }}
                  className="flex h-11 w-7 shrink-0 items-center justify-center text-[#57534e] transition hover:text-[#e85d00] dark:text-neutral-300"
                  aria-label={copy.back}
                >
                  <ArrowLeftIcon className="h-[22px] w-[22px]" />
                </button>
                <FormSteps labels={[copy.step1, copy.step2]} current={step - 1} onChange={index => setStep(index + 1)} disabled={loading} label={isFrench ? "Inscription" : "Registration"} />
              </header>

              <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-5 pt-6 lg:px-12">
                <div className="mx-auto max-w-[430px]">
                  <h1 className="text-[26px] font-black tracking-[-0.03em] text-[#141210] dark:text-white">
                    {step === 1
                      ? (isFrench ? 'Qui êtes-vous ?' : 'Who are you?')
                      : (isFrench ? 'Sécurisez votre compte' : 'Secure your account')}
                  </h1>
                  <p className="mt-1.5 text-[14.5px] font-medium leading-[1.55] text-[#78716c] dark:text-neutral-400">
                    {step === 1
                      ? (!providerAuth
                          ? (isFrench ? 'Nous vérifions votre adresse e-mail pour sécuriser votre compte.' : 'We verify your email to protect your account.')
                          : (isFrench ? 'Indiquez vos informations pour créer votre compte.' : 'Tell us about yourself to create your account.'))
                      : (isFrench ? 'Choisissez votre mot de passe pour terminer votre inscription.' : 'Choose your password to finish signing up.')}
                  </p>

                  {step === 1 && !providerAuth && hasProviderRegistration ? (
                    <div className="mt-5">
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        {authAvailability.google.registration ? <GoogleAuthButton label={copy.google} loading={providerLoading === 'google'} disabled={loading || Boolean(providerLoading)} onClick={handleGoogleSignIn} /> : null}
                        {authAvailability.apple.registration ? <AppleAuthButton label={copy.apple} loading={providerLoading === 'apple'} disabled={loading || Boolean(providerLoading)} onClick={handleAppleSignIn} /> : null}
                      </div>
                      {authAvailability.email.registration ? (
                        <div className="my-4 flex items-center gap-3 text-[13px] font-medium text-[#a8a29e]">
                          <span className="h-px flex-1 bg-[#e7dfd5]" />{copy.divider}<span className="h-px flex-1 bg-[#e7dfd5]" />
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  {providerAuth && step === 1 ? (
                    <div className="mt-5 flex items-center gap-3 rounded-[14px] bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 ring-1 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-100 dark:ring-emerald-400/20">
                      <CheckCircleIcon className="h-[18px] w-[18px]" />
                      <span className="min-w-0 truncate">{providerAuth.provider === 'apple' ? copy.appleConnected : copy.googleConnected} · {form.email}</span>
                    </div>
                  ) : null}

                  {providerAuth || authAvailability.email.registration ? (
                    <form id="register-form" onSubmit={submit} className="mt-[22px] space-y-3.5">
                      {step === 1 ? (
                        <>
                          <div className="space-y-[7px]">
                            <label htmlFor="register-country" className={labelClass}>{isFrench ? 'Pays' : 'Country'}</label>
                            <div className="relative">
                              <select
                                id="register-country"
                                className={`${fieldClass} !appearance-none !pr-9`}
                                value={String(selectedCountry?.id || selectedCountry?._id || '')}
                                onChange={(event) => {
                                  const next = availableCountries.find(
                                    (item) => String(item.id || item._id) === event.target.value
                                  );
                                  if (next) pickCountry(next);
                                }}
                                disabled={countrySwitching || availableCountries.length < 2}
                              >
                                {!availableCountries.length ? (
                                  <option value="">{selectedCountry?.name || 'République du Congo'}</option>
                                ) : (
                                  availableCountries.map((item) => (
                                    <option key={item.id || item._id} value={item.id || item._id}>
                                      {item.flagEmoji || '🌍'} {item.name} ({item.phoneCode})
                                    </option>
                                  ))
                                )}
                              </select>
                              {countrySwitching ? (
                                <ArrowPathIcon className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-[#78716c] h-4 w-4" />
                              ) : (
                                <ChevronDownIcon className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#78716c] h-4 w-4" />
                              )}
                            </div>
                          </div>

                          <div className="grid grid-cols-2 gap-2.5">
                            <div className="space-y-[7px]">
                              <label htmlFor="register-first-name" className={labelClass}>{copy.firstName}</label>
                              <input id="register-first-name" ref={nameRef} type="text" autoComplete="given-name" className={fieldClass} placeholder={copy.firstNamePlaceholder} value={form.firstName} onChange={(event) => setForm((previous) => ({ ...previous, firstName: event.target.value }))} onBlur={() => setForm((previous) => ({ ...previous, firstName: capitalizeName(previous.firstName) }))} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); lastNameRef.current?.focus(); } }} required />
                            </div>
                            <div className="space-y-[7px]">
                              <label htmlFor="register-last-name" className={labelClass}>{copy.lastName}</label>
                              <input id="register-last-name" ref={lastNameRef} type="text" autoComplete="family-name" className={fieldClass} placeholder={copy.lastNamePlaceholder} value={form.lastName} onChange={(event) => setForm((previous) => ({ ...previous, lastName: event.target.value }))} onBlur={() => setForm((previous) => ({ ...previous, lastName: capitalizeName(previous.lastName) }))} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); phoneRef.current?.focus(); } }} required />
                            </div>
                          </div>

                          <div className="space-y-[7px]">
                            <label htmlFor="register-phone" className={labelClass}>{copy.phone}</label>
                            <div className="flex h-14 items-center rounded-[14px] bg-white px-4 shadow-[inset_0_0_0_1px_#e7dfd5] focus-within:shadow-[inset_0_0_0_2px_#e85d00] dark:bg-neutral-900 dark:shadow-[inset_0_0_0_1px_#262626]">
                              <span className="mr-2.5 flex shrink-0 items-center gap-1.5 whitespace-nowrap border-r border-[#ece5db] pr-2.5 text-[14px] font-semibold text-[#57534e] dark:border-neutral-700 dark:text-neutral-300">{selectedCountry?.flagEmoji || '🇨🇬'} {selectedCountry?.phoneCode || '+242'}</span>
                              <input id="register-phone" ref={phoneRef} type="tel" inputMode="tel" autoComplete="tel" className="hd-auth-autofill !h-full !min-h-0 flex-1 !rounded-none !border-0 !bg-transparent !p-0 !text-base !font-medium !shadow-none outline-none placeholder:!text-[#a8a29e] focus:!bg-transparent focus:!shadow-none dark:!bg-transparent dark:!text-white" placeholder="06 00 00 000" value={form.phone} onChange={(event) => setForm((previous) => ({ ...previous, phone: event.target.value }))} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); if (canGoToStep2) goToStep2(); else emailRef.current?.focus(); } }} required />
                            </div>
                          </div>

                          {!providerAuth ? (
                            <div className="space-y-[7px]">
                              <label htmlFor="register-email" className={labelClass}>{isFrench ? 'Adresse e-mail' : 'Email address'}</label>
                              <input id="register-email" ref={emailRef} type="email" inputMode="email" autoComplete="email" autoCapitalize="none" maxLength={254} className={fieldClass} placeholder="exemple@email.com" value={form.email}
                                onChange={(event) => setForm(previous => ({ ...previous, email: event.target.value }))}
                                onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); if (canGoToStep2) goToStep2(); else if (!codeSent) sendEmailOtp(); } }} required />
                              <p className="text-xs text-stone-600 dark:text-neutral-400">{isFrench ? 'Votre code de confirmation sera envoyé à cette adresse.' : 'Your confirmation code will be sent to this address.'}</p>
                            </div>
                          ) : null}
                          {!providerAuth ? (
                            <section className="rounded-2xl bg-white p-3.5 ring-1 ring-inset ring-[#e7dfd5] dark:bg-neutral-900 dark:ring-neutral-800">
                              <div className="flex items-center justify-between gap-3">
                                <p className="text-sm font-bold text-[#141210] dark:text-white">{copy.verificationTitle}</p>
                                {codeSent && !emailVerified ? (
                                  <button type="button" onClick={sendEmailOtp} disabled={codeSending || resendIn > 0} className="min-h-11 text-right text-[12.5px] font-semibold text-[#a8a29e] transition enabled:text-[#b3480a] enabled:hover:text-[#e85d00] disabled:cursor-not-allowed">
                                    {codeSending ? copy.sendingCode : resendIn > 0 ? `${copy.resendCode} dans ${resendIn} s` : copy.resendCode}
                                  </button>
                                ) : null}
                              </div>
                              {!codeSent ? (
                                <button type="button" onClick={sendEmailOtp} disabled={codeSending || !validEmail} className="mt-2.5 flex min-h-[50px] w-full items-center justify-center rounded-[14px] bg-[#faf7f2] text-sm font-bold text-[#b3480a] ring-1 ring-inset ring-[#ece5db] transition hover:text-[#e85d00] disabled:cursor-not-allowed disabled:opacity-55 dark:bg-neutral-800 dark:ring-neutral-700">
                                  {codeSending ? <><ArrowPathIcon className="mr-2 animate-spin h-4 w-4" />{copy.sendingCode}</> : copy.sendCode}
                                </button>
                              ) : (
                                <div className="mt-2.5 grid grid-cols-6 gap-2" onPaste={handleOtpPaste}>
                                  {Array.from({ length: 6 }, (_, index) => (
                                    <input key={index} ref={(node) => { otpRefs.current[index] = node; }} type="text" inputMode="numeric" autoComplete={index === 0 ? 'one-time-code' : 'off'} aria-label={`${isFrench ? 'Chiffre' : 'Digit'} ${index + 1}`} maxLength={index === 0 ? 6 : 1} value={verificationCode[index] || ''} onChange={(event) => updateOtpDigit(index, event.target.value)} onKeyDown={(event) => handleOtpKeyDown(index, event)} disabled={emailVerified || codeVerifying} className="!h-[52px] !min-h-[52px] !w-full !rounded-xl !border-0 !bg-[#faf7f2] !p-0 !text-center !text-xl !font-extrabold !text-[#141210] !shadow-[inset_0_0_0_1px_#ece5db] outline-none focus:!shadow-[inset_0_0_0_2px_#e85d00] disabled:opacity-70 dark:!bg-neutral-800 dark:!text-white dark:!shadow-[inset_0_0_0_1px_#404040]" />
                                  ))}
                                </div>
                              )}
                              {codeVerifying ? <p className="mt-2.5 flex items-center gap-1.5 text-[12.5px] font-medium text-[#78716c]"><ArrowPathIcon className="animate-spin h-3.5 w-3.5" />{copy.verifyingCode}</p> : null}
                              {emailVerified ? <p className="mt-2.5 flex items-center gap-1.5 text-[12.5px] font-semibold text-[#15803d]"><CheckCircleIcon className="h-3.5 w-3.5" />{isFrench ? 'E-mail vérifié' : 'Email verified'}</p> : null}
                              {codeError ? <p role="alert" className="mt-2.5 text-[12.5px] font-medium text-[#b91c1c]">{codeError}</p> : null}
                              {codeMessage && !emailVerified ? <p className="mt-2.5 text-[12.5px] font-medium text-[#78716c]">{codeMessage}</p> : null}
                            </section>
                          ) : null}
                        </>
                      ) : (
                        <>
                          {!providerAuth ? (
                            <>
                              <div className="space-y-[7px]">
                                <label htmlFor="register-password" className={labelClass}>{copy.password}</label>
                                <div className="relative">
                                  <input id="register-password" aria-describedby="password-rules" ref={passwordRef} type={showPassword ? 'text' : 'password'} autoComplete="new-password" className={`${fieldClass} !pr-12`} placeholder={copy.passwordPlaceholder} value={form.password} onChange={(event) => setForm((previous) => ({ ...previous, password: event.target.value }))} required />
                                  <button type="button" onClick={() => setShowPassword((value) => !value)} className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center text-[#78716c] transition hover:text-[#141210]" aria-label={showPassword ? 'Masquer' : 'Afficher'}>{showPassword ? <EyeSlashIcon className="h-[18px] w-[18px]" /> : <EyeIcon className="h-[18px] w-[18px]" />}</button>
                                </div>
                                <div className="flex items-center gap-2 pt-0.5">
                                  {[1, 2, 3, 4].map((segment) => <span key={segment} className={`h-[3px] flex-1 rounded-full ${passwordScore >= segment ? 'bg-[#e85d00]' : 'bg-[#e7dfd5] dark:bg-neutral-800'}`} />)}
                                  <span className="text-[12.5px] font-bold text-[#57534e] dark:text-neutral-300">{passwordStrengthLabel}</span>
                                </div>
                                <div id="password-rules" className="flex flex-wrap gap-1.5 text-xs font-semibold">
                                  {[
                                    [passwordChecks.minLength, isFrench ? '8 caractères min.' : '8+ characters'],
                                    [passwordChecks.hasUppercase, isFrench ? '1 majuscule' : '1 uppercase'],
                                    [passwordChecks.hasNumber, isFrench ? '1 chiffre' : '1 number']
                                  ].map(([met, label]) => (
                                    <span key={label} className={met ? 'rounded-lg bg-emerald-50 px-2 py-1 text-emerald-800' : 'rounded-lg bg-stone-100 px-2 py-1 text-stone-700'}>
                                      {met ? '✓ ' : '○ '}{label}
                                    </span>
                                  ))}
                                  {!passwordChecks.withinLimit && <p role="alert" className="text-red-700">{isFrench ? 'Mot de passe trop long (72 octets maximum).' : 'Password too long (72 bytes maximum).'}</p>}
                                </div>
                              </div>
                              <div className="space-y-[7px]">
                                <label htmlFor="register-confirm-password" className={labelClass}>{isFrench ? 'Confirmer' : 'Confirm'}</label>
                                <div className="relative">
                                  <input id="register-confirm-password" aria-describedby="password-match" aria-invalid={Boolean(form.confirmPassword && form.password !== form.confirmPassword)} ref={confirmRef} type={showConfirmPassword ? 'text' : 'password'} autoComplete="new-password" className={`${fieldClass} !pr-12`} placeholder={copy.confirmPasswordPlaceholder} value={form.confirmPassword} onChange={(event) => setForm((previous) => ({ ...previous, confirmPassword: event.target.value }))} required />
                                  <button type="button" onClick={() => setShowConfirmPassword((value) => !value)} className="absolute right-1 top-1 flex h-11 w-11 items-center justify-center text-[#78716c] transition hover:text-[#141210]" aria-label={showConfirmPassword ? 'Masquer' : 'Afficher'}>{showConfirmPassword ? <EyeSlashIcon className="h-[18px] w-[18px]" /> : <EyeIcon className="h-[18px] w-[18px]" />}</button>
                                </div>
                                <p id="password-match" aria-live="polite" className="text-xs font-semibold">
                                  {form.confirmPassword && (form.password === form.confirmPassword
                                    ? <span className="text-emerald-800">{isFrench ? '✓ Mots de passe identiques' : '✓ Passwords match'}</span>
                                    : <span className="text-red-700">{copy.passwordsMismatch}</span>)}
                                </p>
                              </div>
                            </>
                          ) : null}

                          <p className="text-sm text-[#78716c]">{isFrench ? "Votre adresse de livraison sera demandée lors de votre commande." : "We’ll ask for your delivery address at checkout."}</p>

                          {referralCode ? <p className="rounded-[14px] bg-white px-3.5 py-2.5 text-[12.5px] font-medium text-[#78716c] ring-1 ring-[#e7dfd5] dark:bg-neutral-900 dark:ring-neutral-800">Code de parrainage appliqué : <span className="font-bold text-[#141210] dark:text-white">{referralCode}</span></p> : null}

                          <label className="flex cursor-pointer items-start gap-2.5 text-[13px] font-medium leading-[1.5] text-[#57534e] dark:text-neutral-300">
                            <input type="checkbox" checked={acceptedTerms} onChange={(event) => setAcceptedTerms(event.target.checked)} className="peer sr-only" />
                            <span className="mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white text-transparent ring-1 ring-inset ring-[#d8d0c4] transition peer-checked:bg-[#c2410c] peer-checked:text-white peer-checked:ring-[#c2410c] peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 dark:bg-neutral-900 dark:ring-neutral-700"><CheckIcon strokeWidth={3} className="h-3.5 w-3.5" /></span>
                            <span>{copy.termsLead}{' '}<Link to="/conditions-utilisation" target="_blank" rel="noopener" className="font-bold text-[#141210] underline dark:text-white">{copy.terms}</Link>{' '}{isFrench ? 'et je reconnais avoir lu la' : 'and acknowledge reading the'}{' '}<Link to="/confidentialite" target="_blank" rel="noopener" className="font-bold text-[#141210] underline dark:text-white">{copy.privacy}</Link>. {isFrench ? 'Cela n’active pas les statistiques ou le diagnostic facultatifs.' : 'This does not enable optional analytics or diagnostics.'}</span>
                          </label>
                        </>
                      )}

                      {formError ? <div role="alert" className="rounded-[14px] bg-[#fef2f2] px-4 py-3 text-sm font-semibold text-[#b91c1c] ring-1 ring-[#fecaca] dark:bg-red-500/10 dark:text-red-100 dark:ring-red-400/20">{formError}</div> : null}
                      {slowNetwork && loading ? <p className="text-[12.5px] font-medium text-amber-700 dark:text-amber-200">{copy.slowNetwork}</p> : null}
                    </form>
                  ) : hasRegistration ? (
                    <div role="status" className="mt-5 rounded-[14px] bg-blue-50 px-4 py-3 text-sm font-semibold text-blue-800 ring-1 ring-blue-200">{isFrench ? 'Choisissez Google ou Apple pour créer votre compte.' : 'Choose Google or Apple to create your account.'}</div>
                  ) : (
                    <div role="status" className="mt-5 rounded-[14px] bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800 ring-1 ring-amber-200">{isFrench ? 'La création de compte est temporairement désactivée.' : 'Account creation is temporarily disabled.'}</div>
                  )}
                </div>
              </div>

              {(providerAuth || authAvailability.email.registration) ? (
                <footer className="sticky bottom-0 bg-[#f6f3ee] px-6 pb-6 pt-4 dark:bg-neutral-950 lg:px-12">
                  <div className="mx-auto max-w-[430px]">
                    {step === 1 ? (
                      <button type="button" onClick={goToStep2} disabled={!canGoToStep2} className="flex h-14 w-full items-center justify-center rounded-2xl bg-[#e85d00] px-5 text-[17px] font-extrabold text-white transition hover:bg-[#f45f00] disabled:cursor-not-allowed disabled:opacity-55">{copy.continueStep2}</button>
                    ) : (
                      <button type="submit" form="register-form" disabled={!canSubmit} className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#c2410c] px-5 text-[17px] font-extrabold text-white transition hover:bg-[#f45f00] disabled:cursor-not-allowed disabled:opacity-55">{loading ? <ArrowPathIcon className="animate-spin h-[18px] w-[18px]" /> : null}{loading ? copy.creatingAccount : copy.createAccount}</button>
                    )}
                    <p className="mt-3 text-center text-[13px] font-medium text-[#78716c]">{copy.haveAccount}{' '}<Link to="/login" state={{ from }} className="font-bold text-[#b3480a] hover:text-[#e85d00]">{copy.signIn}</Link></p>
                  </div>
                </footer>
              ) : null}
            </>
          ) : (
            <div className="flex min-h-[100dvh] items-center justify-center p-6 lg:min-h-[700px]">
              <AuthSuccessCard variant="register" loading={loading || finalizing} title={copy.successTitle} description={copy.successDescription} statusText={sessionFailed
                ? (isFrench ? 'Compte créé. Autorisez le stockage sur cet appareil puis réessayez.' : 'Account created. Allow storage on this device and try again.')
                : copy.successStatus} actions={[{ key: 'go-dashboard', label: copy.goDashboard, primary: true, disabled: finalizing, onClick: () => completeRegistration(from) }, { key: 'complete-profile', label: copy.completeProfile, primary: false, disabled: finalizing, onClick: () => completeRegistration('/profile') }]} />
            </div>
          )}
        </section>
        <CommerceAuthPanel mode="register" />
      </div>
    </div>
  );
}
