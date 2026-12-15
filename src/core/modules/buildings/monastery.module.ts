import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const monasteryModule: BuildingModuleDefinition = {
  id: 'monastery',
  entityType: 'building',
  tier: 4,
  visualKind: 'monastery',
  getParams: (params) => params.buildings.monastery,
};
