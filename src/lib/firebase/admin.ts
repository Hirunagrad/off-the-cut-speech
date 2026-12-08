import * as admin from "firebase-admin";

// The Admin SDK is only needed by the Stripe webhook and the nightly
// challenge job. It is created on first use, so the app still builds and
// runs when the service-account keys aren't set (payments off).

export const isAdminConfigured = () =>
  Boolean(process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY);

function getApp() {
  if (!isAdminConfigured()) {
    throw new Error(
      "Firebase Admin is not configured. Set FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY."
    );
  }
  if (!admin.apps.length) {
    admin.initializeApp({
      credential: admin.credential.cert({
        projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "off-the-cuff-speech",
        clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
        privateKey: process.env.FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n"),
      }),
    });
  }
  return admin.app();
}

export const getAdminDb = () => getApp().firestore();
export const getAdminAuth = () => getApp().auth();
