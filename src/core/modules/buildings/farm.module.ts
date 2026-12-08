import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const farmModule: BuildingModuleDefinition = {
  id: 'farm',
  entityType: 'building',
  tier: 2,
  visualKind: 'farm',
  getParams: (params) => params.buildings.farm,
};
