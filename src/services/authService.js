import { sendPasswordResetEmail, signOut } from 'firebase/auth';
import { auth } from '../config/firebase';
import { fetchWithAuth } from './apiConfig';
import { normalizeLocation } from './normalizers';
import { consentedAttribution } from '../utils/attribution';

const KNOWN_ROLES = ['client', 'artisan', 'admin'];

// A session is only ever built from a complete server user record. An empty
// or malformed response (no uid, or a role we do not recognise) is an error,
// never a default 'client' session.
function publicUser(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Account setup is incomplete. Please sign in again.');
  }
  const uid = typeof value.uid === 'string' ? value.uid.trim() : '';
  if (!uid) {
    throw new Error('Account setup is incomplete. Please sign in again.');
  }
  if (!KNOWN_ROLES.includes(value.role)) {
    throw new Error('Account setup is incomplete. Please sign in again.');
  }
  return {
    uid,
    first_name: value.first_name || '',
    last_name: value.last_name || '',
    email: value.email || auth.currentUser?.email || '',
    phone: value.phone || value.phone_number || auth.currentUser?.phoneNumber || '',
    phoneNumber: value.phone_number || value.phone || auth.currentUser?.phoneNumber || '',
    role: value.role,
    language: value.language || 'en',
  };
}

function persistUser(value) {
  return publicUser(value);
}

function userFromResponse(response) {
  return response?.user || response?.data?.user || response?.data;
}

function fileFrom(value) {
  return value?.file || value;
}

export const REFERRAL_CODE_KEY = 'artiva_referral_code';

/** Referral code captured from a ?ref= share link (AppContext stores it). */
export function pendingReferralCode() {
  try {
    return window.localStorage.getItem(REFERRAL_CODE_KEY) || null;
  } catch {
    return null;
  }
}

function clearReferralCodeIfSettled(response) {
  // Attribution is stored once server-side; once the server has answered
  // (attributed, already attributed, self/invalid/unknown) stop resending.
  if (response?.referral) {
    try { window.localStorage.removeItem(REFERRAL_CODE_KEY); } catch { /* ignore */ }
  }
}

export const AuthService = {
  async login(idToken, role = 'client') {
    const requestedRole = role === 'artisan' ? 'artisan' : 'client';
    const response = await fetchWithAuth('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ idToken, role: requestedRole, referral_code: pendingReferralCode() || undefined, attribution: consentedAttribution() || undefined }),
    });
    clearReferralCodeIfSettled(response);
    const user = persistUser(userFromResponse(response));
    return { user };
  },

  async verifyFirebaseToken(idToken, role = 'client') {
    return this.login(idToken, role);
  },

  async register(idToken, firstName, lastName) {
    const response = await fetchWithAuth('/api/auth/register/client', {
      method: 'POST',
      body: JSON.stringify({
        idToken,
        first_name: String(firstName || '').trim(),
        last_name: String(lastName || '').trim(),
        role: 'client',
        referral_code: pendingReferralCode() || undefined,
        attribution: consentedAttribution() || undefined,
      }),
    });
    clearReferralCodeIfSettled(response);
    const user = persistUser(userFromResponse(response));
    return { user };
  },

  async registerClient({ idToken, first_name, last_name }) {
    return this.register(idToken, first_name, last_name);
  },

  async registerArtisan(data) {
    const firebaseUser = auth.currentUser;
    if (!firebaseUser?.uid || !firebaseUser.phoneNumber) {
      throw new Error('A verified phone sign-in is required before artisan registration.');
    }

    const idDocument = fileFrom(data.id_document || data.id_photo);
    const workPhotos = (data.work_photos || []).map(fileFrom).filter((file) => file instanceof File);
    if (!(idDocument instanceof File)) throw new Error('A valid identity document is required.');
    if (workPhotos.length < 3 || workPhotos.length > 5) {
      throw new Error('Upload between 3 and 5 work photos.');
    }
    if (!data.bank_details?.account_name || !data.bank_details?.account_number || !data.bank_details?.bank_code) {
      throw new Error('A verified payout account is required.');
    }
    if (data.ndpr_consent !== true) {
      throw new Error('Accept the Terms and Privacy Policy before submitting.');
    }

    const payload = {
      first_name: String(data.first_name || '').trim(),
      last_name: String(data.last_name || '').trim(),
      phone: firebaseUser.phoneNumber,
      trade: data.trade,
      location: normalizeLocation(data.location),
      tagline: String(data.tagline || '').trim(),
      experience_years: Number(data.experience_years || 0),
      hourly_rate: Number(data.hourly_rate || 0),
      services: data.services || data.skills || [],
      nin: String(data.nin || ''),
      ndpr_consent: true,
      referral_code: pendingReferralCode() || undefined,
      attribution: consentedAttribution() || undefined,
      bank_details: {
        account_name: data.bank_details.account_name,
        account_number: data.bank_details.account_number,
        bank_code: data.bank_details.bank_code,
      },
    };

    const response = await fetchWithAuth('/api/artisans', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    const profile = response.data?.data || response.data?.profile || response.data || {};
    const uid = profile.uid || firebaseUser.uid;

    const idForm = new FormData();
    idForm.append('file', idDocument);
    await fetchWithAuth(`/api/artisans/${encodeURIComponent(uid)}/id-document`, {
      method: 'POST',
      body: idForm,
    });

    for (const file of workPhotos) {
      const photoForm = new FormData();
      photoForm.append('file', file);
      await fetchWithAuth(`/api/artisans/${encodeURIComponent(uid)}/photo`, {
        method: 'POST',
        body: photoForm,
      });
    }

    return { success: true, artisanId: uid, uid, data: profile };
  },

  async signupArtisan(data) {
    return this.registerArtisan(data);
  },

  async verifyPhoneOtp() {
    throw new Error('Complete phone verification with the Firebase SMS confirmation first.');
  },

  async resetPassword(email) {
    // Firebase sends the reset email itself; the backend has no mailer and
    // must never hand out reset links (account-takeover risk).
    const address = String(email || '').trim();
    if (!address) throw new Error('Enter your email address first.');
    await sendPasswordResetEmail(auth, address);
    return { success: true };
  },

  async getMe() {
    const response = await fetchWithAuth('/api/auth/me');
    return persistUser(userFromResponse(response));
  },

  async setLanguage(language) {
    const response = await fetchWithAuth('/api/auth/me/language', {
      method: 'PATCH',
      body: JSON.stringify({ language }),
    });
    return response.data?.language || language;
  },

  async logout() {
    await signOut(auth);
  },
};
