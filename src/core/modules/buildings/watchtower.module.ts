import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const watchtowerModule: BuildingModuleDefinition = {
  id: 'watchtower',
  entityType: 'building',
  tier: 3,
  visualKind: 'watchtower',
  getParams: (params) => params.buildings.watchtower,
};
