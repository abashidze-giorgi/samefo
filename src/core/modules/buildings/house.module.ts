import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const houseModule: BuildingModuleDefinition = {
  id: 'house',
  entityType: 'building',
  tier: 2,
  visualKind: 'house',
  getParams: (params) => params.buildings.house,
};
