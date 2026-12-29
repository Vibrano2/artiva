import { auth, initAnalyticsIfConsented } from '../config/firebase';
import { getDb } from '../config/firestore';
import { hasAnalyticsConsent } from '../utils/consent';
import { apiClient } from './apiConfig';

export const AnalyticsService = {
  async log(eventType, metadata = {}) {
    if (!hasAnalyticsConsent() || !/^[a-z][a-z0-9_]{0,39}$/.test(eventType)) return;
    const analytics = await initAnalyticsIfConsented();
    if (!analytics) return;
    const { logEvent: logAnalyticsEvent } = await import('firebase/analytics');
    const safeMetadata = Object.fromEntries(
      Object.entries(metadata).filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value))
    );
    logAnalyticsEvent(analytics, eventType, safeMetadata);
  },
};

function createdAtMillis(value) {
  if (typeof value?.toMillis === 'function') return value.toMillis();
  if (typeof value?._seconds === 'number') return value._seconds * 1000;
  return 0;
}

export const NotificationService = {
  // onError is optional; when provided, a failed subscription is reported as
  // an error instead of being disguised as "no notifications".
  subscribe(callback, onError) {
    const uid = auth.currentUser?.uid;
    if (!uid) {
      if (typeof onError === 'function') {
        onError(new Error('Authentication required.'));
      } else {
        callback([]);
      }
      return () => {};
    }
    let unsubscribe = null;
    let cancelled = false;
    getDb().then(({ db, collection, limit, onSnapshot, query, where }) => {
      if (cancelled) return;
      const notifications = query(
        collection(db, 'notifications'),
        where('recipient_uid', '==', uid),
        limit(100)
      );
      unsubscribe = onSnapshot(notifications, (snapshot) => {
        const values = snapshot.docs
          .map((item) => ({ id: item.id, ...item.data() }))
          .sort((left, right) => createdAtMillis(right.created_at) - createdAtMillis(left.created_at));
        callback(values);
      }, (error) => {
        if (typeof onError === 'function') onError(error);
        else callback([]);
      });
    }).catch((error) => {
      if (typeof onError === 'function') onError(error);
      else callback([]);
    });
    return () => {
      cancelled = true;
      if (unsubscribe) unsubscribe();
    };
  },

  async markRead(notificationId) {
    const { db, doc, updateDoc } = await getDb();
    await updateDoc(doc(db, 'notifications', notificationId), { read: true });
    return { success: true };
  },

  async getWhatsAppPreferences() {
    const res = await apiClient.get('/api/notifications/preferences');
    return res.data;
  },

  async setWhatsAppOptIn(whatsappOptIn) {
    const res = await apiClient.patch('/api/notifications/preferences', { whatsappOptIn });
    return res.data;
  },

  async markAllRead() {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Authentication required.');
    const { db, collection, getDocs, limit, query, where, writeBatch } = await getDb();
    const snapshot = await getDocs(query(
      collection(db, 'notifications'),
      where('recipient_uid', '==', uid),
      where('read', '==', false),
      limit(100)
    ));
    const batch = writeBatch(db);
    snapshot.docs.forEach((item) => batch.update(item.ref, { read: true }));
    await batch.commit();
    return { success: true, count: snapshot.size };
  },
};
