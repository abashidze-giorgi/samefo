import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const infantryBarracksModule: BuildingModuleDefinition = {
  id: 'infantry_barracks',
  entityType: 'building',
  tier: 4,
  visualKind: 'infantry_barracks',
  getParams: (params) => params.buildings.infantry_barracks,
};
