/** Public endpoints; never put credentials in an Expo public environment variable. */
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'https://skyjet-six.vercel.app').replace(/\/$/, '');
