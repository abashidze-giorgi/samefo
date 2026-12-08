import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const samamasakhlisoModule: BuildingModuleDefinition = {
  id: 'samamasakhliso',
  entityType: 'building',
  tier: 1,
  visualKind: 'samamasakhliso',
  getParams: (params) => params.buildings.samamasakhliso,
};
