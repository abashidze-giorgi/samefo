import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const stoneWallModule: BuildingModuleDefinition = {
  id: 'stone_wall',
  entityType: 'building',
  tier: 3,
  visualKind: 'stone_wall',
  getParams: (params) => params.buildings.stone_wall,
};
