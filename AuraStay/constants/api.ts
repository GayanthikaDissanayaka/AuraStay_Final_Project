import Constants from 'expo-constants';

/**
 * Flask API address for the phone app.
 *
 * Set EXPO_PUBLIC_API_URL in .env to the PC's LAN URL, for example
 * http://192.168.1.20:5000. If omitted during Expo development, the app uses
 * the host address from Metro's hostUri. The phone and PC must be on a network
 * that can reach each other, and Flask must bind to 0.0.0.0.
 */
const devHost = Constants.expoConfig?.hostUri?.split(':')[0];
const isLoopbackHost = ['localhost', '127.0.0.1', '::1', '10.0.2.2'].includes(devHost || '');
const inferredDevUrl = devHost && !isLoopbackHost ? `http://${devHost}:5000` : '';

export const API_URL = (process.env.EXPO_PUBLIC_API_URL || inferredDevUrl).replace(/\/+$/, '');
