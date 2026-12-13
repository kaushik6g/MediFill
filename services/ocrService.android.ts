import { readAngle } from './angleScan';

export async function recognizeText(uri: string): Promise<string> {
  const angle = await readAngle(uri);
  return angle.passes[0].lines.map(line => line.text).join('\n');
}
