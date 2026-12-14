// Rapier interaction groups: upper 16 bits = memberships, lower 16 bits = filter.
const G_GROUND = 0x0001;
const G_CAR = 0x0002;
const G_BARRIER = 0x0004;
const G_PROXY = 0x0008; // kinematic stand-ins for remote players
const ALL = 0xffff;
const pack = (member, filter) => ((member & 0xffff) << 16) | (filter & 0xffff);

export const GROUPS = {
  ground: pack(G_GROUND, ALL),
  barrier: pack(G_BARRIER, G_CAR),
  car: pack(G_CAR, G_GROUND | G_BARRIER | G_CAR | G_PROXY),
  proxy: pack(G_PROXY, G_CAR),
  // wheel rays only see the ground
  wheelRay: pack(ALL, G_GROUND),
};
