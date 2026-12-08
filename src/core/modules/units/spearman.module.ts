import type { UnitModuleDefinition } from '../../registry/entityRegistry.ts';

export const spearmanModule: UnitModuleDefinition = {
  id: 'spearman',
  entityType: 'unit',
  supportsGender: false,
  visualKind: 'spearman',
  getParams: (params) => params.units.spearman,
};
