import type { BuildingModuleDefinition } from '../../registry/entityRegistry.ts';

export const smithyModule: BuildingModuleDefinition = {
  id: 'smithy',
  entityType: 'building',
  tier: 3,
  visualKind: 'smithy',
  getParams: (params) => params.buildings.smithy,
};
