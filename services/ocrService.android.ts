import { NativeModules } from 'react-native';

// Metro resolves this implementation on Android. No photo or text is sent to a web service.
export async function recognizeText(uri: string): Promise<string> {
  if (!NativeModules.MediFillScanner) throw new Error('Install the MediFill Android build to scan offline.');
  return NativeModules.MediFillScanner.recognize(uri);
}
