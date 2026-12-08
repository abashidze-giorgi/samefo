import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const artilleryFoundryModule: BuildingModuleDefinition = {
  id: 'artillery_foundry',
  entityType: 'building',
  tier: 4,
  visualKind: 'artillery_foundry',
  getParams: (params) => params.buildings.artillery_foundry,
};
