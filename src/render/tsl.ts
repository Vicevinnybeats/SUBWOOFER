/**
 * TSL is a dynamically composed node graph; its generated typings reject many valid
 * chains. Shader code goes through this one untyped door, everything else is strict.
 */
import * as TSL from 'three/tsl';
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type N = any;
export const T = TSL as unknown as Record<string, N>;
