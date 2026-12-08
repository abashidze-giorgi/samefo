import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const academyModule: BuildingModuleDefinition = {
  id: 'academy',
  entityType: 'building',
  tier: 4,
  visualKind: 'academy',
  getParams: (params) => params.buildings.academy,
};
