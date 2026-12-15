import type { BuildingParam, GameParameters, UnitParam } from '../types.ts';

export interface BuildingModuleDefinition {
  id: string;
  entityType: 'building';
  tier: number;
  visualKind:
    | 'samamasakhliso'
    | 'house'
    | 'warehouse'
    | 'farm'
    | 'market'
    | 'coal_mine'
    | 'iron_mine'
    | 'gold_mine'
    | 'smithy'
    | 'infantry_barracks'
    | 'archer_barracks'
    | 'cavalry_barracks'
    | 'academy'
    | 'monastery'
    | 'artillery_foundry'
    | 'palisade'
    | 'stone_wall'
    | 'wood_gate'
    | 'gate'
    | 'watchtower'
    | 'generic';
  getParams: (params: GameParameters) => BuildingParam;
}

export interface UnitModuleDefinition {
  id: string;
  entityType: 'unit';
  supportsGender: boolean;
  visualKind:
    | 'worker'
    | 'swordsman'
    | 'spearman'
    | 'monaspa_infantry'
    | 'archer'
    | 'crossbowman'
    | 'kipchak_horse_archer'
    | 'cavalry'
    | 'heavy_cavalry'
    | 'monaspa_cavalry'
    | 'cannon'
    | 'multi_barrel_organ'
    | 'siege_bombard'
    | 'generic';
  getParams: (params: GameParameters) => UnitParam;
}

export type RegisteredEntityModule =
  | BuildingModuleDefinition
  | UnitModuleDefinition;

class EntityModuleRegistryImpl {
  private buildings = new Map<string, BuildingModuleDefinition>();
  private units = new Map<string, UnitModuleDefinition>();

  registerBuilding(moduleDef: BuildingModuleDefinition): void {
    this.buildings.set(moduleDef.id, moduleDef);
  }

  registerUnit(moduleDef: UnitModuleDefinition): void {
    this.units.set(moduleDef.id, moduleDef);
  }

  getBuilding(id: string): BuildingModuleDefinition | undefined {
    return this.buildings.get(id);
  }

  getUnit(id: string): UnitModuleDefinition | undefined {
    return this.units.get(id);
  }

  getEntity(id: string): RegisteredEntityModule | undefined {
    return this.buildings.get(id) ?? this.units.get(id);
  }

  listBuildings(): BuildingModuleDefinition[] {
    return Array.from(this.buildings.values()).sort((a, b) => a.tier - b.tier);
  }

  listUnits(): UnitModuleDefinition[] {
    return Array.from(this.units.values());
  }

  listAll(): RegisteredEntityModule[] {
    return [...this.listBuildings(), ...this.listUnits()];
  }
}

export const EntityRegistry = new EntityModuleRegistryImpl();
