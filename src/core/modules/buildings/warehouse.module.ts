import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const warehouseModule: BuildingModuleDefinition = {
  id: 'warehouse',
  entityType: 'building',
  tier: 2,
  visualKind: 'warehouse',
  getParams: (params) => params.buildings.warehouse,
};
