import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const ironMineModule: BuildingModuleDefinition = {
  id: 'iron_mine',
  entityType: 'building',
  tier: 2,
  visualKind: 'iron_mine',
  getParams: (params) => params.buildings.iron_mine,
};
