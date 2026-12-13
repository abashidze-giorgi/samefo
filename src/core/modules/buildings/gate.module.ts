import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const gateModule: BuildingModuleDefinition = {
  id: 'gate',
  entityType: 'building',
  tier: 3,
  visualKind: 'gate',
  getParams: (params) => params.buildings.gate,
};
