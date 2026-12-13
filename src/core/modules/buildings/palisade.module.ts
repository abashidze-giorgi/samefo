import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const palisadeModule: BuildingModuleDefinition = {
  id: 'palisade',
  entityType: 'building',
  tier: 2,
  visualKind: 'palisade',
  getParams: (params) => params.buildings.palisade,
};
