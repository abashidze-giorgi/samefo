import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const woodGateModule: BuildingModuleDefinition = {
  id: 'wood_gate',
  entityType: 'building',
  tier: 1,
  visualKind: 'wood_gate',
  getParams: (params) => params.buildings.wood_gate,
};
