/** Small deterministic generator, so a found walk can be repeated. */
export function seeded(seed: number) {
  let value = seed;
  return (below: number) => {
    value = (Math.imul(value, 1_103_515_245) + 12_345) & 0x7fffffff;
    return (value >>> 8) % below;
  };
}
