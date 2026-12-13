import { NativeModules } from 'react-native';
import type { Angle, ScanPass } from '../utils/scanAngles';

export async function readAngle(uri: string): Promise<Angle> {
  if (!NativeModules.MediFillScanner) throw new Error('The MediFill Android build is required.');
  const passes: ScanPass[] = JSON.parse(await NativeModules.MediFillScanner.recognize(uri));
  if (!passes.some(pass => pass.lines.some(line => line.text.trim()))) throw new Error('EMPTY');
  return { uri, passes: passes.filter(pass => pass.lines.length > 0) };
}
