/** Texture-array layers. Each facade tile covers 2 window bays x 2 floors. */
export const LAYER = {
  brick: 0, grid: 1, curtain: 2, ribbon: 3, deco: 4, plaster: 5,
  shop: 6, base: 7, interior: 8, concrete: 9, metal: 10, warehouse: 11,
} as const;
export const LAYER_COUNT = 12;
