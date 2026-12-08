import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const goldMineModule: BuildingModuleDefinition = {
  id: 'gold_mine',
  entityType: 'building',
  tier: 2,
  visualKind: 'gold_mine',
  getParams: (params) => params.buildings.gold_mine,
};
