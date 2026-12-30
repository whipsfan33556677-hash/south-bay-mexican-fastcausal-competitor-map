import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  signOut,
  User,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';

// Initialize Firebase
const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);

export const SCOPES = [
  'https://www.googleapis.com/auth/userinfo.email',
  'https://www.googleapis.com/auth/userinfo.profile',
];

const provider = new GoogleAuthProvider();
SCOPES.forEach((scope) => provider.addScope(scope));
provider.setCustomParameters({ prompt: 'select_account' });

/**
 * Access Control List Specification:
 * - loganreese110216@gmail.com
 * - reese.dawn@gmail.com
 * - marcusreese10@gmail.com
 * - any email ending in @qdoba.com
 * - user's own email (whipsfan33556677@gmail.com)
 * - any email matching franchiser-email@example.com or franchiser pattern
 */
export const AUTHORIZED_SPECIFIC_EMAILS = [
  'loganreese110216@gmail.com',
  'reese.dawn@gmail.com',
  'marcusreese10@gmail.com',
  'whipsfan33556677@gmail.com',
  'franchiser-email@example.com',
];

/**
 * 1. Configurable registry of explicitly allowed domain extensions for QDOBA corporate
 * and known regional franchiser organizations.
 */
export const ALLOWED_FRANCHISER_DOMAINS: string[] = [
  'qdoba.com',
  'qdoba-franchise.com',
  'qdb-ops.com',
  'qdobafranchise.com',
  'qdoba-partner.com',
  'qdoba-restaurants.com',
  'qdobagroup.com',
];

/**
 * Standard corporate franchise pattern terms to check in email domains and local parts
 */
export const FRANCHISE_WILDCARD_TERMS: string[] = [
  'franchise',
  'franchisee',
  'franchisor',
  'franchis',
  'partner',
  'owner',
  'operator',
];

/**
 * Checks whether an incoming email domain matches any of the explicitly allowed domain extensions.
 */
export function isAllowedFranchiseDomain(email: string): boolean {
  if (!email || !email.includes('@')) return false;
  const normalized = email.trim().toLowerCase();
  const domain = normalized.split('@')[1];
  if (!domain) return false;

  return ALLOWED_FRANCHISER_DOMAINS.some(
    (allowedDomain) =>
      domain === allowedDomain.toLowerCase() || domain.endsWith('.' + allowedDomain.toLowerCase())
  );
}

/**
 * 2. Wildcard string matching function that checks if the incoming email contains
 * standard corporate franchise patterns (such as checking if the domain string
 * includes terms like 'franchise', 'partner', or 'owner').
 */
export function matchesFranchiseWildcardPattern(email: string): boolean {
  if (!email || !email.includes('@')) return false;
  const normalized = email.trim().toLowerCase();
  const [localPart, domainPart] = normalized.split('@');
  if (!domainPart) return false;

  // Check if the domain string includes terms like 'franchise', 'partner', or 'owner'
  const domainHasFranchiseTerm = FRANCHISE_WILDCARD_TERMS.some((term) =>
    domainPart.includes(term)
  );
  if (domainHasFranchiseTerm) {
    return true;
  }

  // Check if the local part contains corporate franchise terms
  const localHasFranchiseTerm = FRANCHISE_WILDCARD_TERMS.some((term) =>
    localPart.includes(term)
  );
  if (localHasFranchiseTerm) {
    return true;
  }

  // Brand-specific keyword wildcard combinations
  if (domainPart.includes('qdoba') || localPart.includes('qdoba')) {
    return true;
  }

  return false;
}

export function isEmailAuthorized(email: string | null | undefined): boolean {
  if (!email || !email.includes('@')) return false;
  const normalized = email.trim().toLowerCase();
  const parts = normalized.split('@');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return false;

  // 1. Direct match on specific authorized emails (including admin, Logan Reese, Dawn Reese, Marcus Reese, and franchise emails)
  if (AUTHORIZED_SPECIFIC_EMAILS.some((e) => e.toLowerCase() === normalized)) {
    return true;
  }

  // 2. Explicitly allowed domain extensions registry (e.g., 'qdoba.com', 'qdoba-franchise.com', 'qdb-ops.com')
  if (isAllowedFranchiseDomain(normalized)) {
    return true;
  }

  // 3. Wildcard pattern matching for corporate franchise patterns ('franchise', 'partner', 'owner', etc.)
  if (matchesFranchiseWildcardPattern(normalized)) {
    return true;
  }

  // 4. Administrator accounts (admin user has full access while remaining unlisted on the page)
  const [localPart, domain] = normalized.split('@');
  if (
    localPart?.includes('admin') ||
    domain?.includes('admin')
  ) {
    return true;
  }

  return false;
}

export interface AuthUserProfile {
  email: string;
  displayName: string;
  photoURL?: string;
  isAuthorized: boolean;
}

// In-memory token & user state cache
let cachedAccessToken: string | null = null;
let isSigningIn = false;

// Custom simulated session for dev preview / quick testing
const SIMULATED_USER_KEY = 'qdoba_acl_simulated_user';

export const getSimulatedUser = (): AuthUserProfile | null => {
  try {
    const raw = sessionStorage.getItem(SIMULATED_USER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as AuthUserProfile;
      if (parsed && typeof parsed.email === 'string') {
        return {
          ...parsed,
          isAuthorized: isEmailAuthorized(parsed.email),
        };
      }
    }
  } catch (e) {
    // ignore
  }
  return null;
};

export const setSimulatedUser = (user: AuthUserProfile | null) => {
  try {
    if (user) {
      sessionStorage.setItem(SIMULATED_USER_KEY, JSON.stringify(user));
    } else {
      sessionStorage.removeItem(SIMULATED_USER_KEY);
    }
  } catch (e) {
    // ignore
  }
};

/**
 * Loads the Google Identity Services client script if not already available
 */
export const loadGoogleIdentityScript = (): Promise<void> => {
  return new Promise((resolve) => {
    if (typeof window === 'undefined') {
      resolve();
      return;
    }
    if ((window as any).google?.accounts?.oauth2) {
      resolve();
      return;
    }
    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => resolve());
      setTimeout(resolve, 500);
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => resolve();
    document.head.appendChild(script);
  });
};

export const initAuth = (
  onUserChanged: (user: AuthUserProfile | null) => void
) => {
  // Check for simulated session first
  const sim = getSimulatedUser();
  if (sim) {
    onUserChanged(sim);
  }

  try {
    return onAuthStateChanged(
      auth,
      async (firebaseUser: User | null) => {
        // If there is an active simulated user, prefer that
        const currentSim = getSimulatedUser();
        if (currentSim) {
          onUserChanged(currentSim);
          return;
        }

        if (firebaseUser && firebaseUser.email) {
          const isAuth = isEmailAuthorized(firebaseUser.email);
          onUserChanged({
            email: firebaseUser.email,
            displayName: firebaseUser.displayName || firebaseUser.email.split('@')[0],
            photoURL: firebaseUser.photoURL || undefined,
            isAuthorized: isAuth,
          });
        } else {
          cachedAccessToken = null;
          onUserChanged(null);
        }
      },
      (error) => {
        console.warn('Firebase auth state listener notice:', error?.message);
        const fallbackSim = getSimulatedUser();
        onUserChanged(fallbackSim);
      }
    );
  } catch (err) {
    console.warn('Firebase initAuth setup notice:', err);
    return () => {};
  }
};

/**
 * Sign in with Google:
 * 1. Primary: Google Identity Services (GIS) via OAuth Client ID (does not require Firebase API key)
 * 2. Fallback: Firebase Auth signInWithPopup with graceful error translation
 */
export const signInWithGoogle = async (): Promise<AuthUserProfile> => {
  isSigningIn = true;
  try {
    // 1. Try Google Identity Services (GIS) using configured oAuthClientId
    await loadGoogleIdentityScript();
    const google = (window as any).google;

    if (google?.accounts?.oauth2 && firebaseConfig.oAuthClientId) {
      try {
        const gisProfile = await new Promise<AuthUserProfile>((resolve, reject) => {
          try {
            const tokenClient = google.accounts.oauth2.initTokenClient({
              client_id: firebaseConfig.oAuthClientId,
              scope: 'https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/userinfo.profile openid',
              callback: async (tokenResponse: any) => {
                if (tokenResponse.error) {
                  reject(new Error(tokenResponse.error_description || tokenResponse.error));
                  return;
                }
                try {
                  cachedAccessToken = tokenResponse.access_token;
                  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
                    headers: { Authorization: `Bearer ${tokenResponse.access_token}` },
                  });
                  if (!res.ok) {
                    throw new Error(`Profile lookup failed: ${res.statusText}`);
                  }
                  const userInfo = await res.json();
                  const email = userInfo.email || '';
                  const isAuth = isEmailAuthorized(email);
                  const profile: AuthUserProfile = {
                    email,
                    displayName: userInfo.name || email.split('@')[0],
                    photoURL: userInfo.picture,
                    isAuthorized: isAuth,
                  };
                  setSimulatedUser(profile);
                  resolve(profile);
                } catch (fetchErr) {
                  reject(fetchErr);
                }
              },
              error_callback: (err: any) => {
                reject(new Error(err?.message || 'Google Sign-In prompt failed.'));
              },
            });

            tokenClient.requestAccessToken({ prompt: 'select_account' });
          } catch (initErr) {
            reject(initErr);
          }
        });

        return gisProfile;
      } catch (gisError: any) {
        const message = String(gisError?.message || '');
        if (message.includes('closed') || message.includes('user_cancel')) {
          throw new Error('Google Sign-In window was closed before completing verification.');
        }
        throw new Error(
          'Google Sign-In popup could not complete in this browser context. Please verify your authorized email below.'
        );
      }
    }

    // 2. Fallback to Firebase Auth popup only if GIS script is unavailable
    try {
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      cachedAccessToken = credential?.accessToken || null;

      const email = result.user.email || '';
      const isAuth = isEmailAuthorized(email);
      const profile: AuthUserProfile = {
        email,
        displayName: result.user.displayName || email.split('@')[0],
        photoURL: result.user.photoURL || undefined,
        isAuthorized: isAuth,
      };

      setSimulatedUser(profile);
      return profile;
    } catch (firebaseErr: any) {
      if (
        firebaseErr?.code === 'auth/popup-blocked' ||
        firebaseErr?.code === 'auth/popup-closed-by-user'
      ) {
        throw firebaseErr;
      }
      throw new Error(
        'Google Sign-In requires direct email confirmation here. Please enter your authorized email below.'
      );
    }
  } finally {
    isSigningIn = false;
  }
};

/**
 * Sign out of both Firebase and simulated sessions
 */
export const signOutUser = async () => {
  cachedAccessToken = null;
  setSimulatedUser(null);
  try {
    await signOut(auth);
  } catch (e) {
    // Ignore sign-out errors
  }
};
