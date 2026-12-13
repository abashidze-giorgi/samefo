// Auto-synced from config/game-parameters.json for Node 22 native TS compatibility (no JSON import attributes needed)
export const RAW_GAME_PARAMETERS = {
  "version": 19,
  "general": {
    "gameTitle": "სამეფო",
    "gameSubtitle": "შუასაუკუნეების საქართველოს 2.5D სტრატეგია",
    "defaultRegionalStyle": "adjara",
    "mapWidth": 256,
    "mapHeight": 256,
    "tickRateMs": 120,
    "speedMultipliers": [
      1,
      2
    ],
    "startingWorkersCount": 10,
    "startingBuildingsCount": 0,
    "basePopulationCap": 15,
    "workerGenderLabels": {
      "male": "კაცი",
      "female": "ქალი"
    },
    "gatherRange": 0.65,
    "buildRange": 0.85,
    "dropoffRange": 0.85,
    "farmGatherAmount": 1,
    "repairHpPerSecond": 1,
    "spawnRadius": 2,
    "unitVisualScale": 1,
    "unitMinSpacing": 0.42,
    "darbaziDropoffDurationSec": 1,
    "buildingCollisionScale": 0.72,
    "buildingMinSpacingTiles": 1,
    "defaultAggroRange": 6.5,
    "defendAreaLeashRange": 7.5,
    "skirmishRetreatRatio": 0.5,
    "minZoom": 0.25,
    "maxZoom": 5,
    "defaultZoom": 1
  },
  "mapGeneration": {
    "seed": 1980,
    "starterClearingRadius": 10,
    "forestClusters": {
      "minCount": 30,
      "maxCount": 50,
      "minSize": 30,
      "maxSize": 120
    },
    "quarryClusters": {
      "minCount": 20,
      "maxCount": 50,
      "minSize": 20,
      "maxSize": 50
    },
    "hillClusters": {
      "minCount": 14,
      "maxCount": 24,
      "minSize": 12,
      "maxSize": 32
    },
    "mountainClusters": {
      "minCount": 7,
      "maxCount": 13,
      "minSize": 10,
      "maxSize": 24
    },
    "goldDeposits": {
      "minCount": 4,
      "maxCount": 7
    },
    "ironDeposits": {
      "minCount": 5,
      "maxCount": 9
    },
    "coalDeposits": {
      "minCount": 5,
      "maxCount": 9
    },
    "tileReserves": {
      "woodMin": 2000,
      "woodMax": 5000,
      "stoneMin": 2000,
      "stoneMax": 5000
    },
    "farmEconomy": {
      "initialFoodReserve": 3000,
      "reseedWoodCost": 100,
      "sowTimeSec": 30,
      "reseedTimeSec": 60,
      "farmRetryIntervalSec": 5
    }
  },
  "limits": {
    "maxTotalBuildingsPerPlayer": 300,
    "maxTotalUnitsPerPlayer": 499,
    "maxBuildingCounts": {
      "samamasakhliso": 5,
      "house": 50,
      "warehouse": 2,
      "farm": 10,
      "market": 3,
      "coal_mine": 6,
      "iron_mine": 6,
      "gold_mine": 6,
      "smithy": 4,
      "infantry_barracks": 2,
      "archer_barracks": 2,
      "cavalry_barracks": 2,
      "academy": 1,
      "artillery_foundry": 2,
      "mine": 8,
      "palisade": 200,
      "stone_wall": 200,
      "gate": 30,
      "watchtower": 30
    },
    "maxUnitCounts": {
      "worker": 9999,
      "swordsman": 9999,
      "spearman": 9999,
      "archer": 9999,
      "crossbowman": 9999,
      "cavalry": 9999,
      "heavy_cavalry": 9999,
      "cannon": 9999
    }
  },
  "resources": {
    "food": {
      "id": "food",
      "name": "საჭმელი",
      "color": "#D99B26",
      "startingAmount": 150,
      "gatherSpeedPerSec": 1
    },
    "wood": {
      "id": "wood",
      "name": "ხე",
      "color": "#9B6B3E",
      "startingAmount": 200,
      "gatherSpeedPerSec": 1
    },
    "stone": {
      "id": "stone",
      "name": "ქვა",
      "color": "#A3A198",
      "startingAmount": 0,
      "gatherSpeedPerSec": 1
    },
    "iron": {
      "id": "iron",
      "name": "რკინა",
      "color": "#8293A1",
      "startingAmount": 0,
      "gatherSpeedPerSec": 1
    },
    "gold": {
      "id": "gold",
      "name": "ოქრო",
      "color": "#E5B942",
      "startingAmount": 0,
      "gatherSpeedPerSec": 1
    },
    "coal": {
      "id": "coal",
      "name": "ნახშირი",
      "color": "#6E6A66",
      "startingAmount": 0,
      "gatherSpeedPerSec": 1
    }
  },
  "terrain": {
    "plain": {
      "id": "plain",
      "name": "ვაკე",
      "speedModifierPercent": 0,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 0,
      "buildable": true,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "hill": {
      "id": "hill",
      "name": "გორაკი",
      "speedModifierPercent": -15,
      "attackModifierPercent": 20,
      "defenseModifierPercent": 25,
      "buildable": true,
      "passable": true,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "mountain": {
      "id": "mountain",
      "name": "მთა (კლდე)",
      "speedModifierPercent": -100,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 0,
      "buildable": false,
      "passable": false,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "forest": {
      "id": "forest",
      "name": "ტყე",
      "speedModifierPercent": -20,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 15,
      "buildable": false,
      "passable": false,
      "gatherResource": "wood",
      "gatherAmount": 10
    },
    "quarry": {
      "id": "quarry",
      "name": "ქვის კარიერი",
      "speedModifierPercent": -10,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 10,
      "buildable": false,
      "gatherResource": "stone",
      "gatherAmount": 8
    },
    "gold_deposit": {
      "id": "gold_deposit",
      "name": "ოქროს მადანი",
      "speedModifierPercent": -10,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 10,
      "buildable": false,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "coal_deposit": {
      "id": "coal_deposit",
      "name": "ნახშირის მადანი",
      "speedModifierPercent": -10,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 10,
      "buildable": false,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "iron_deposit": {
      "id": "iron_deposit",
      "name": "რკინის მადანი",
      "speedModifierPercent": -10,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 10,
      "buildable": false,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "road_dirt": {
      "id": "road_dirt",
      "name": "სოფლის გზა",
      "speedModifierPercent": 25,
      "attackModifierPercent": 0,
      "defenseModifierPercent": -5,
      "buildable": false,
      "passable": true,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "road_cobble": {
      "id": "road_cobble",
      "name": "ქვაფენილის გზა",
      "speedModifierPercent": 50,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 0,
      "buildable": false,
      "passable": true,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "road_royal": {
      "id": "road_royal",
      "name": "სამეფო გზა",
      "speedModifierPercent": 80,
      "attackModifierPercent": 5,
      "defenseModifierPercent": 0,
      "buildable": false,
      "passable": true,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "river": {
      "id": "river",
      "name": "მდინარე",
      "speedModifierPercent": -100,
      "attackModifierPercent": -20,
      "defenseModifierPercent": -20,
      "buildable": false,
      "passable": false,
      "gatherResource": null,
      "gatherAmount": 0
    },
    "bridge": {
      "id": "bridge",
      "name": "ხიდი",
      "speedModifierPercent": 15,
      "attackModifierPercent": 0,
      "defenseModifierPercent": 5,
      "buildable": false,
      "gatherResource": null,
      "gatherAmount": 0
    }
  },
  "roadConstruction": {
    "road_dirt": {
      "cost": {
        "food": 0,
        "wood": 5,
        "stone": 10,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "buildTimeSec": 4
    },
    "road_cobble": {
      "cost": {
        "food": 0,
        "wood": 10,
        "stone": 20,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "buildTimeSec": 7
    },
    "road_royal": {
      "cost": {
        "food": 0,
        "wood": 0,
        "stone": 35,
        "iron": 0,
        "gold": 15,
        "coal": 0
      },
      "buildTimeSec": 10
    }
  },
  "buildings": {
    "samamasakhliso": {
      "id": "samamasakhliso",
      "name": "დარბაზი",
      "shortName": "დარბაზი",
      "description": "სოფლის მთავარი დარბაზი და თემის საბჭო. უშვებს გლეხებს (ქალს ან კაცს შემთხვევითად) და ხსნის ეკონომიკურ შენობებს.",
      "requiresBuildings": [],
      "isDropoff": true,
      "footprintW": 3,
      "footprintH": 3,
      "visualScale": 5.6,
      "maxLevel": 3,
      "upgradeTimeSec": 14,
      "upgradeBaseCost": {
        "food": 80,
        "wood": 150,
        "stone": 120,
        "iron": 25,
        "gold": 20,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.6,
      "hpBonusPerLevelPercent": 30,
      "populationBonus": 15,
      "mineOreVisual": null,
      "maxHp": 1500,
      "baseDefense": 8,
      "buildTimeSec": 30,
      "cost": {
        "food": 0,
        "wood": 120,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 6,
      "extractsResources": [],
      "trainsUnits": [
        "worker"
      ],
      "requirements": [],
      "requiredTerrain": null
    },
    "house": {
      "id": "house",
      "name": "აჭარული სახლი",
      "shortName": "სახლი",
      "description": "საცხოვრებელი სახლი. ყოველი დონე ზრდის მოსახლეობის (იუნიტების) მაქსიმალურ ლიმიტს.",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "isDropoff": false,
      "footprintW": 2,
      "footprintH": 2,
      "visualScale": 3.4,
      "maxLevel": 3,
      "upgradeTimeSec": 8,
      "upgradeBaseCost": {
        "food": 20,
        "wood": 70,
        "stone": 30,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.5,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 6,
      "mineOreVisual": null,
      "maxHp": 260,
      "baseDefense": 4,
      "buildTimeSec": 7,
      "cost": {
        "food": 0,
        "wood": 65,
        "stone": 15,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 6,
      "extractsResources": [],
      "trainsUnits": [],
      "requirements": [],
      "requiredTerrain": null
    },
    "warehouse": {
      "id": "warehouse",
      "name": "საწყობი",
      "shortName": "საწყობი",
      "description": "ბეღელი და რესურსების ჩასაბარებელი საწყობი. ააშენე ტყესთან, ქვის კარიერთან ან ფერმასთან ახლოს გლეხების გზის შესამცირებლად.",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "isDropoff": true,
      "footprintW": 2,
      "footprintH": 2,
      "visualScale": 3.8,
      "maxLevel": 3,
      "upgradeTimeSec": 9,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 90,
        "stone": 45,
        "iron": 10,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.5,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 0,
      "mineOreVisual": null,
      "maxHp": 900,
      "baseDefense": 5,
      "buildTimeSec": 8,
      "cost": {
        "food": 0,
        "wood": 90,
        "stone": 20,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 6,
      "extractsResources": [],
      "trainsUnits": [],
      "requiredTerrain": null,
      "requirements": []
    },
    "farm": {
      "id": "farm",
      "name": "ფერმა",
      "shortName": "ფერმა",
      "description": "სათესი ყანა და კალო. გლეხები აქ აგროვებენ საჭმელს და ტვირთით მიაქვთ უახლოეს საწყობში ან დარბაზში.",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "isDropoff": false,
      "footprintW": 3,
      "footprintH": 3,
      "visualScale": 3.8,
      "maxLevel": 3,
      "upgradeTimeSec": 10,
      "upgradeBaseCost": {
        "food": 30,
        "wood": 85,
        "stone": 30,
        "iron": 10,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.5,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 0,
      "mineOreVisual": null,
      "maxHp": 900,
      "baseDefense": 4,
      "buildTimeSec": 9,
      "cost": {
        "food": 0,
        "wood": 300,
        "stone": 150,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 5,
      "extractsResources": [],
      "trainsUnits": [],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "დონე 2 — გაფართოებული ყანა",
          "description": "ზრდის ფერმის  საკვების მარაგს.",
          "upgradeTimeSec": 300,
          "cost": {
            "food": 1500,
            "wood": 1500,
            "stone": 500,
            "iron": 500,
            "gold": 0,
            "coal": 0
          },
          "effects": [
            {
              "kind": "resource_reserve_flat",
              "value": 250
            }
          ],
          "requirements": []
        },
        {
          "level": 3,
          "name": "დონე 3 — ნაყოფიერი მამულის ყანა",
          "description": "მაქსიმალურად ზრდის ფერმის  საკვების მარაგს და მოპოვების სიჩქარეს.",
          "upgradeTimeSec": 12,
          "cost": {
            "food": 3000,
            "wood": 3000,
            "stone": 1500,
            "iron": 1500,
            "gold": 1500,
            "coal": 1500
          },
          "effects": [
            {
              "kind": "production_percent",
              "value": 100
            },
            {
              "kind": "resource_reserve_flat",
              "value": 100
            }
          ],
          "requirements": [
            {
              "kind": "tech",
              "techId": "tech_wheelbarrows"
            },
            {
              "kind": "building",
              "buildingId": "house",
              "minLevel": 1
            },
            {
              "kind": "building",
              "buildingId": "warehouse",
              "minLevel": 1
            },
            {
              "kind": "building",
              "buildingId": "smithy",
              "minLevel": 1
            },
            {
              "kind": "building",
              "buildingId": "market",
              "minLevel": 1
            },
            {
              "kind": "tech",
              "techId": "tech_iron_plow"
            }
          ]
        }
      ],
      "requirements": [
        {
          "kind": "building",
          "buildingId": "samamasakhliso",
          "minLevel": 1
        }
      ],
      "requiredTerrain": null
    },
    "coal_mine": {
      "id": "coal_mine",
      "name": "ნახშირის მაღარო",
      "shortName": "ნახშირის მაღარო",
      "description": "იდგმება მხოლოდ ნახშირის მადანზე. ვითარდება ინდივიდუალურად (+50% მოპოვება თითო დონეზე).",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "isDropoff": false,
      "footprintW": 2,
      "footprintH": 2,
      "visualScale": 3.6,
      "maxLevel": 3,
      "upgradeTimeSec": 11,
      "upgradeBaseCost": {
        "food": 25,
        "wood": 90,
        "stone": 45,
        "iron": 15,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.6,
      "hpBonusPerLevelPercent": 30,
      "populationBonus": 0,
      "mineOreVisual": "coal",
      "requiredTerrain": "coal_deposit",
      "maxHp": 340,
      "baseDefense": 6,
      "buildTimeSec": 10,
      "cost": {
        "food": 30,
        "wood": 85,
        "stone": 25,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 7
      },
      "productionCycleSec": 1,
      "extractsResources": [
        "coal"
      ],
      "trainsUnits": [],
      "requirements": []
    },
    "iron_mine": {
      "id": "iron_mine",
      "name": "რკინის მაღარო",
      "shortName": "რკინის მაღარო",
      "description": "იდგმება მხოლოდ რკინის მადანზე. ვითარდება ინდივიდუალურად (+50% მოპოვება თითო დონეზე).",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "isDropoff": false,
      "footprintW": 2,
      "footprintH": 2,
      "visualScale": 3.6,
      "maxLevel": 3,
      "upgradeTimeSec": 11,
      "upgradeBaseCost": {
        "food": 30,
        "wood": 95,
        "stone": 50,
        "iron": 0,
        "gold": 10,
        "coal": 15
      },
      "upgradeCostMultiplier": 1.6,
      "hpBonusPerLevelPercent": 30,
      "populationBonus": 0,
      "mineOreVisual": "iron",
      "requiredTerrain": "iron_deposit",
      "maxHp": 340,
      "baseDefense": 6,
      "buildTimeSec": 11,
      "cost": {
        "food": 30,
        "wood": 85,
        "stone": 25,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 8,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 1,
      "extractsResources": [
        "iron"
      ],
      "trainsUnits": [],
      "requirements": []
    },
    "gold_mine": {
      "id": "gold_mine",
      "name": "ოქროს მაღარო",
      "shortName": "ოქროს მაღარო",
      "description": "იდგმება მხოლოდ ოქროს მადანზე. ვითარდება ინდივიდუალურად (+50% მოპოვება თითო დონეზე).",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "isDropoff": false,
      "footprintW": 2,
      "footprintH": 2,
      "visualScale": 3.6,
      "maxLevel": 3,
      "upgradeTimeSec": 12,
      "upgradeBaseCost": {
        "food": 35,
        "wood": 100,
        "stone": 60,
        "iron": 20,
        "gold": 0,
        "coal": 20
      },
      "upgradeCostMultiplier": 1.65,
      "hpBonusPerLevelPercent": 30,
      "populationBonus": 0,
      "mineOreVisual": "gold",
      "requiredTerrain": "gold_deposit",
      "maxHp": 350,
      "baseDefense": 6,
      "buildTimeSec": 12,
      "cost": {
        "food": 30,
        "wood": 85,
        "stone": 25,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 5,
        "coal": 0
      },
      "productionCycleSec": 1,
      "extractsResources": [
        "gold"
      ],
      "trainsUnits": [],
      "requirements": []
    },
    "smithy": {
      "id": "smithy",
      "name": "სამჭედლო",
      "shortName": "სამჭედლო",
      "description": "იარაღისა და აბჯრის გამოგონებების სახელოსნო; ხსნის სამივე ყაზარმას და სასწავლებელს (პასიურ ბონუსს არ იძლევა — გამოგონებები ისწავლება აქ).",
      "requiresBuildings": [
        "samamasakhliso",
        "farm",
        "iron_mine"
      ],
      "isDropoff": false,
      "footprintW": 2,
      "footprintH": 2,
      "visualScale": 4,
      "maxLevel": 3,
      "upgradeTimeSec": 12,
      "upgradeBaseCost": {
        "food": 40,
        "wood": 95,
        "stone": 65,
        "iron": 35,
        "gold": 20,
        "coal": 30
      },
      "upgradeCostMultiplier": 1.6,
      "hpBonusPerLevelPercent": 25,
      "populationBonus": 0,
      "mineOreVisual": null,
      "maxHp": 380,
      "baseDefense": 9,
      "buildTimeSec": 14,
      "cost": {
        "food": 55,
        "wood": 110,
        "stone": 60,
        "iron": 35,
        "gold": 15,
        "coal": 25
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 8,
      "extractsResources": [],
      "trainsUnits": [],
      "requirements": [],
      "requiredTerrain": null
    },
    "infantry_barracks": {
      "id": "infantry_barracks",
      "name": "სპას ყაზარმა",
      "shortName": "სპას ყაზარმა",
      "description": "ქვეითი სპას საგუშაგო და საწვრთნელი ყაზარმა. წვრთნის ხმალოსნებს (დონე I) და შუბოსნებს (დონე II).",
      "requiresBuildings": [
        "smithy"
      ],
      "isDropoff": false,
      "footprintW": 3,
      "footprintH": 3,
      "visualScale": 4.8,
      "maxLevel": 3,
      "upgradeTimeSec": 14,
      "upgradeBaseCost": {
        "food": 70,
        "wood": 130,
        "stone": 110,
        "iron": 45,
        "gold": 25,
        "coal": 20
      },
      "upgradeCostMultiplier": 1.65,
      "hpBonusPerLevelPercent": 30,
      "populationBonus": 0,
      "mineOreVisual": null,
      "maxHp": 520,
      "baseDefense": 10,
      "buildTimeSec": 30,
      "cost": {
        "food": 50,
        "wood": 120,
        "stone": 80,
        "iron": 30,
        "gold": 15,
        "coal": 10
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 8,
      "extractsResources": [],
      "trainsUnits": [
        "swordsman",
        "spearman"
      ],
      "requiredTerrain": null,
      "requirements": []
    },
    "archer_barracks": {
      "id": "archer_barracks",
      "name": "მშვილდოსნების ყაზარმა",
      "shortName": "მშვილდოსნების ყაზარმა",
      "description": "მსროლელთა სასროლეთი და ყაზარმა. წვრთნის მშვილდოსნებს (დონე I) და მეარბალეტეებს (დონე II).",
      "requiresBuildings": [
        "smithy"
      ],
      "isDropoff": false,
      "footprintW": 3,
      "footprintH": 2,
      "visualScale": 4.2,
      "maxLevel": 3,
      "upgradeTimeSec": 13,
      "upgradeBaseCost": {
        "food": 60,
        "wood": 140,
        "stone": 85,
        "iron": 35,
        "gold": 25,
        "coal": 15
      },
      "upgradeCostMultiplier": 1.6,
      "hpBonusPerLevelPercent": 28,
      "populationBonus": 0,
      "mineOreVisual": null,
      "maxHp": 440,
      "baseDefense": 8,
      "buildTimeSec": 12,
      "cost": {
        "food": 45,
        "wood": 130,
        "stone": 55,
        "iron": 20,
        "gold": 15,
        "coal": 10
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 8,
      "extractsResources": [],
      "trainsUnits": [
        "archer",
        "crossbowman"
      ],
      "requiredTerrain": null,
      "requirements": []
    },
    "cavalry_barracks": {
      "id": "cavalry_barracks",
      "name": "მხედრების ყაზარმა",
      "shortName": "მხედრების ყაზარმა",
      "description": "საჯინიბო და ცხენოსანთა ყაზარმა. წვრთნის მსუბუქ მხედრებს (დონე I) და აზნაურ მძიმე მხედრებს (დონე II).",
      "requiresBuildings": [
        "smithy"
      ],
      "isDropoff": false,
      "footprintW": 3,
      "footprintH": 3,
      "visualScale": 4.6,
      "maxLevel": 3,
      "upgradeTimeSec": 15,
      "upgradeBaseCost": {
        "food": 90,
        "wood": 140,
        "stone": 100,
        "iron": 50,
        "gold": 40,
        "coal": 25
      },
      "upgradeCostMultiplier": 1.65,
      "hpBonusPerLevelPercent": 30,
      "populationBonus": 0,
      "mineOreVisual": null,
      "maxHp": 500,
      "baseDefense": 9,
      "buildTimeSec": 14,
      "cost": {
        "food": 70,
        "wood": 135,
        "stone": 75,
        "iron": 35,
        "gold": 25,
        "coal": 15
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 8,
      "extractsResources": [],
      "trainsUnits": [
        "cavalry",
        "heavy_cavalry"
      ],
      "requirements": [],
      "requiredTerrain": null
    },
    "academy": {
      "id": "academy",
      "name": "სასწავლებელი",
      "shortName": "სასწავლებელი",
      "description": "ძველქართული სასწავლებელი და გამოგონებების კერა. ხსნის სამეფო სამხედრო და არქიტექტურულ კვლევებს.",
      "requiresBuildings": [
        "smithy"
      ],
      "isDropoff": false,
      "footprintW": 3,
      "footprintH": 3,
      "visualScale": 5.2,
      "maxLevel": 3,
      "upgradeTimeSec": 16,
      "upgradeBaseCost": {
        "food": 80,
        "wood": 150,
        "stone": 140,
        "iron": 30,
        "gold": 60,
        "coal": 20
      },
      "upgradeCostMultiplier": 1.7,
      "hpBonusPerLevelPercent": 30,
      "populationBonus": 0,
      "mineOreVisual": null,
      "maxHp": 540,
      "baseDefense": 9,
      "buildTimeSec": 15,
      "cost": {
        "food": 60,
        "wood": 140,
        "stone": 120,
        "iron": 20,
        "gold": 45,
        "coal": 15
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 8,
      "extractsResources": [],
      "trainsUnits": [],
      "requiredTerrain": null,
      "requirements": []
    },
    "market": {
      "id": "market",
      "name": "ბაზარი",
      "shortName": "ბაზარი",
      "description": "აჭარული სავაჭრო ბაზარი. გამოიყენება მხოლოდ რესურსების გაცვლისთვის (დინამიკური სავაჭრო კურსით).",
      "requiresBuildings": [
        "warehouse"
      ],
      "isDropoff": false,
      "footprintW": 3,
      "footprintH": 2,
      "visualScale": 4.2,
      "maxLevel": 1,
      "upgradeTimeSec": 12,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.55,
      "hpBonusPerLevelPercent": 0,
      "populationBonus": 0,
      "mineOreVisual": null,
      "maxHp": 760,
      "baseDefense": 6,
      "buildTimeSec": 11,
      "cost": {
        "food": 30,
        "wood": 110,
        "stone": 55,
        "iron": 10,
        "gold": 15,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 8,
      "extractsResources": [],
      "trainsUnits": [],
      "requirements": [],
      "upgradeLevels": [],
      "requiredTerrain": null
    },
    "artillery_foundry": {
      "id": "artillery_foundry",
      "name": "საზარბაზნე სახელოსნო",
      "shortName": "საზარბაზნე",
      "description": "საარტილერიო სამჭედლო და არსენალი. ასხამს ბრინჯაოს ზარბაზნებს და ხსნის საალყო არტილერიისა და დენთის გამოგონებებს.",
      "requiresBuildings": [
        "smithy",
        "academy"
      ],
      "isDropoff": false,
      "footprintW": 3,
      "footprintH": 3,
      "visualScale": 4.8,
      "maxLevel": 3,
      "upgradeTimeSec": 18,
      "upgradeBaseCost": {
        "food": 90,
        "wood": 160,
        "stone": 150,
        "iron": 85,
        "gold": 75,
        "coal": 65
      },
      "upgradeCostMultiplier": 1.7,
      "hpBonusPerLevelPercent": 32,
      "populationBonus": 0,
      "mineOreVisual": null,
      "maxHp": 680,
      "baseDefense": 11,
      "buildTimeSec": 17,
      "cost": {
        "food": 70,
        "wood": 150,
        "stone": 130,
        "iron": 65,
        "gold": 55,
        "coal": 45
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 10,
      "extractsResources": [],
      "trainsUnits": [
        "cannon"
      ],
      "requiredTerrain": null,
      "requirements": []
    },
    "palisade": {
      "id": "palisade",
      "name": "ხის მესერი",
      "shortName": "მესერი",
      "description": "მსუბუქი თავდაცვითი ღობე სოფლის საზღვრების დასაცავად. იდგმება ერთმანეთზე მიდებით.",
      "requiresBuildings": [],
      "isDropoff": false,
      "isFortification": true,
      "allowAdjacentWall": true,
      "footprintW": 1,
      "footprintH": 1,
      "visualScale": 1.9,
      "maxLevel": 1,
      "upgradeTimeSec": 8,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.5,
      "hpBonusPerLevelPercent": 0,
      "populationBonus": 0,
      "mineOreVisual": null,
      "maxHp": 350,
      "baseDefense": 6,
      "buildTimeSec": 4,
      "cost": {
        "food": 0,
        "wood": 25,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 10,
      "extractsResources": [],
      "trainsUnits": [],
      "requiredTerrain": null,
      "requirements": [],
      "upgradeLevels": []
    },
    "stone_wall": {
      "id": "stone_wall",
      "name": "ქვის გალავანი",
      "shortName": "გალავანი",
      "description": "მტკიცე თლილი ქვის კედელი ქონგურებით. ბლოკავს მტრის გავლას და იდგმება ღრეჩოს გარეშე.",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "isDropoff": false,
      "isFortification": true,
      "allowAdjacentWall": true,
      "footprintW": 1,
      "footprintH": 1,
      "visualScale": 2.3,
      "maxLevel": 1,
      "upgradeTimeSec": 10,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.5,
      "hpBonusPerLevelPercent": 0,
      "populationBonus": 0,
      "mineOreVisual": null,
      "maxHp": 900,
      "baseDefense": 14,
      "buildTimeSec": 7,
      "cost": {
        "food": 0,
        "wood": 10,
        "stone": 45,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 10,
      "extractsResources": [],
      "trainsUnits": [],
      "requiredTerrain": null,
      "requirements": [
        {
          "kind": "building",
          "buildingId": "samamasakhliso",
          "minLevel": 2
        }
      ],
      "upgradeLevels": []
    },
    "gate": {
      "id": "gate",
      "name": "სამეფო კარიბჭე",
      "shortName": "კარიბჭე",
      "description": "გასახსნელი და დასაკეტი თაღოვანი კარიბჭე გალავანში. ღია მდგომარეობაში ატარებს საკუთარ და მოკავშირე ჯარებს.",
      "requiresBuildings": [
        "samamasakhliso"
      ],
      "isDropoff": false,
      "isFortification": true,
      "isGate": true,
      "allowAdjacentWall": true,
      "footprintW": 1,
      "footprintH": 1,
      "visualScale": 2.5,
      "maxLevel": 1,
      "upgradeTimeSec": 12,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.5,
      "hpBonusPerLevelPercent": 0,
      "populationBonus": 0,
      "mineOreVisual": null,
      "maxHp": 1100,
      "baseDefense": 12,
      "buildTimeSec": 10,
      "cost": {
        "food": 0,
        "wood": 35,
        "stone": 60,
        "iron": 10,
        "gold": 0,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 10,
      "extractsResources": [],
      "trainsUnits": [],
      "requiredTerrain": null,
      "requirements": [
        {
          "kind": "building",
          "buildingId": "samamasakhliso",
          "minLevel": 2
        }
      ],
      "upgradeLevels": []
    },
    "watchtower": {
      "id": "watchtower",
      "name": "საგუშაგო კოშკი",
      "shortName": "კოშკი",
      "description": "გამაგრებული თავდაცვითი კოშკი, რომელიც ავტომატურად ესვრის ისრებს მოახლოებულ მტრებს.",
      "requiresBuildings": [
        "samamasakhliso",
        "archer_barracks"
      ],
      "isDropoff": false,
      "isFortification": true,
      "allowAdjacentWall": true,
      "attackDamage": 18,
      "attackRange": 6.5,
      "attackCooldownSec": 1.5,
      "footprintW": 2,
      "footprintH": 2,
      "visualScale": 4.2,
      "maxLevel": 2,
      "upgradeTimeSec": 14,
      "upgradeBaseCost": {
        "food": 0,
        "wood": 90,
        "stone": 140,
        "iron": 30,
        "gold": 25,
        "coal": 0
      },
      "upgradeCostMultiplier": 1.6,
      "hpBonusPerLevelPercent": 35,
      "populationBonus": 0,
      "mineOreVisual": null,
      "maxHp": 850,
      "baseDefense": 12,
      "buildTimeSec": 14,
      "cost": {
        "food": 0,
        "wood": 80,
        "stone": 120,
        "iron": 15,
        "gold": 10,
        "coal": 0
      },
      "productionPerCycle": {
        "food": 0,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      },
      "productionCycleSec": 10,
      "extractsResources": [],
      "trainsUnits": [],
      "requiredTerrain": null,
      "requirements": [],
      "upgradeLevels": [
        {
          "level": 2,
          "name": "გამაგრებული ციხე-კოშკი",
          "description": "აძლიერებს კოშკის კედლებს (+35% HP, +4 დაცვა).",
          "upgradeTimeSec": 14,
          "cost": {
            "food": 0,
            "wood": 90,
            "stone": 140,
            "iron": 30,
            "gold": 25,
            "coal": 0
          },
          "effects": [
            {
              "kind": "hp_percent",
              "value": 35
            },
            {
              "kind": "defense_flat",
              "value": 4
            }
          ],
          "requirements": []
        }
      ]
    }
  },
  "units": {
    "worker": {
      "id": "worker",
      "name": "გლეხი",
      "description": "სოფლის გლეხი (ქალი ან კაცი). აშენებს შენობებს და აგროვებს ხეს, ქვასა და საჭმელს.",
      "branch": "civilian",
      "requiredBuildingLevel": 1,
      "maxHp": 75,
      "baseAttack": 0.8,
      "baseDefense": 2,
      "baseSpeed": 0.5,
      "attackRange": 0.4,
      "attackCooldownSec": 1.5,
      "trainTimeSec": 15,
      "canBuild": true,
      "gatherCycleSec": 1,
      "carryCapacity": 15,
      "cost": {
        "food": 100,
        "wood": 0,
        "stone": 0,
        "iron": 0,
        "gold": 0,
        "coal": 0
      }
    },
    "swordsman": {
      "id": "swordsman",
      "name": "ხმალოსანი",
      "description": "ქართველი ქვეითი მეომარი ფარითა და ხმლით. ძლიერია ახლო ბრძოლაში.",
      "branch": "infantry",
      "requiredBuildingLevel": 1,
      "maxHp": 250,
      "baseAttack": 18,
      "baseDefense": 8,
      "baseSpeed": 1.75,
      "attackRange": 1.4,
      "attackCooldownSec": 1.2,
      "trainTimeSec": 6,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "cost": {
        "food": 250,
        "wood": 80,
        "stone": 0,
        "iron": 25,
        "gold": 10,
        "coal": 0
      }
    },
    "spearman": {
      "id": "spearman",
      "name": "შუბოსანი",
      "description": "მძიმე ქვეითი გრძელი შუბითა და ჯაჭვის პერანგით. იხსნება სპას ყაზარმის II დონეზე.",
      "branch": "infantry",
      "requiredBuildingLevel": 2,
      "maxHp": 170,
      "baseAttack": 22,
      "baseDefense": 11,
      "baseSpeed": 1.65,
      "attackRange": 1.8,
      "attackCooldownSec": 1.3,
      "trainTimeSec": 7,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "cost": {
        "food": 60,
        "wood": 25,
        "stone": 0,
        "iron": 35,
        "gold": 15,
        "coal": 15
      }
    },
    "archer": {
      "id": "archer",
      "name": "მშვილდოსანი",
      "description": "შორსმსროლელი მეომარი. ეფექტურია გორაკებიდან და საყრდენი პოზიციებიდან.",
      "branch": "ranged",
      "requiredBuildingLevel": 1,
      "maxHp": 150,
      "baseAttack": 15,
      "baseDefense": 4,
      "baseSpeed": 1.95,
      "attackRange": 4.2,
      "attackCooldownSec": 1.4,
      "trainTimeSec": 6,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "cost": {
        "food": 150,
        "wood": 150,
        "stone": 0,
        "iron": 5,
        "gold": 10,
        "coal": 0
      }
    },
    "crossbowman": {
      "id": "crossbowman",
      "name": "მეარბალეტე",
      "description": "მძიმე მსროლელი ჯავშნის გამჭოლი ისრით. იხსნება მშვილდოსნების ყაზარმის II დონეზე.",
      "branch": "ranged",
      "requiredBuildingLevel": 2,
      "maxHp": 115,
      "baseAttack": 23,
      "baseDefense": 6,
      "baseSpeed": 1.7,
      "attackRange": 4.8,
      "attackCooldownSec": 1.7,
      "trainTimeSec": 8,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "cost": {
        "food": 55,
        "wood": 45,
        "stone": 0,
        "iron": 25,
        "gold": 20,
        "coal": 10
      }
    },
    "cavalry": {
      "id": "cavalry",
      "name": "მხედარი",
      "description": "აზნაური კავალერისტი. გამოირჩევა მაღალი სიჩქარითა და ძლიერი შეტევით.",
      "branch": "cavalry",
      "requiredBuildingLevel": 1,
      "maxHp": 350,
      "baseAttack": 24,
      "baseDefense": 9,
      "baseSpeed": 2.8,
      "attackRange": 1.5,
      "attackCooldownSec": 1.1,
      "trainTimeSec": 8,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "cost": {
        "food": 500,
        "wood": 100,
        "stone": 0,
        "iron": 150,
        "gold": 100,
        "coal": 0
      }
    },
    "heavy_cavalry": {
      "id": "heavy_cavalry",
      "name": "აზნაური მხედარი",
      "description": "აბჯროსანი ქართველი აზნაური კავალერისტი. იხსნება მხედრების ყაზარმის II დონეზე.",
      "branch": "cavalry",
      "requiredBuildingLevel": 2,
      "maxHp": 240,
      "baseAttack": 32,
      "baseDefense": 13,
      "baseSpeed": 2.55,
      "attackRange": 1.6,
      "attackCooldownSec": 1.15,
      "trainTimeSec": 10,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "cost": {
        "food": 95,
        "wood": 25,
        "stone": 0,
        "iron": 50,
        "gold": 45,
        "coal": 25
      }
    },
    "cannon": {
      "id": "cannon",
      "name": "ზარბაზანი",
      "description": "ბრინჯაოს საალყო ზარბაზანი. ანგრევს კედლებსა და ნაგებობებს შორი მანძილიდან და აზიანებს ახლომდებარე მტრებს.",
      "branch": "artillery",
      "requiredBuildingLevel": 1,
      "maxHp": 220,
      "baseAttack": 55,
      "baseDefense": 4,
      "baseSpeed": 0.9,
      "attackRange": 6.5,
      "attackCooldownSec": 3.4,
      "trainTimeSec": 16,
      "canBuild": false,
      "gatherCycleSec": 0,
      "carryCapacity": 0,
      "splashRadius": 1.4,
      "buildingDamageMultiplier": 2.5,
      "cost": {
        "food": 60,
        "wood": 120,
        "stone": 0,
        "iron": 90,
        "gold": 75,
        "coal": 60
      }
    }
  },
  "technologies": {
    "tech_wheelbarrows": {
      "id": "tech_wheelbarrows",
      "name": "საზიდარი ურიკები",
      "description": "ზრდის გლეხების ტვირთამწეობას (+10 ერთეული).",
      "buildingModuleId": "warehouse",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 10,
      "value": 10,
      "effectKind": "carry_capacity_flat",
      "cost": {
        "food": 40,
        "wood": 90,
        "stone": 0,
        "iron": 15,
        "gold": 15,
        "coal": 0
      },
      "requirements": []
    },
    "tech_bronze_ordnance": {
      "id": "tech_bronze_ordnance",
      "name": "ბრინჯაოს ზარბაზნების ჩამოსხმა",
      "description": "აძლიერებს საარტილერიო და საბრძოლო შენაერთების შეტევას (+25%).",
      "buildingModuleId": "artillery_foundry",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 16,
      "value": 25,
      "effectKind": "attack_percent",
      "cost": {
        "food": 70,
        "wood": 80,
        "stone": 60,
        "iron": 85,
        "gold": 75,
        "coal": 70
      },
      "requirements": []
    },
    "tech_steel_forging": {
      "id": "tech_steel_forging",
      "name": "ფოლადის წრთობა",
      "description": "ზრდის ყველა საბრძოლო იუნიტის შეტევას.",
      "buildingModuleId": "smithy",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 12,
      "value": 20,
      "effectKind": "attack_percent",
      "cost": {
        "food": 40,
        "wood": 0,
        "stone": 0,
        "iron": 45,
        "gold": 25,
        "coal": 35
      },
      "requirements": []
    },
    "tech_royal_tactics": {
      "id": "tech_royal_tactics",
      "name": "სამეფო სტრატეგია",
      "description": "ზრდის ყველა რესურსის შეგროვების სიჩქარეს.",
      "buildingModuleId": "academy",
      "requiredBuildingLevel": 2,
      "researchTimeSec": 16,
      "value": 20,
      "effectKind": "gather_speed_percent",
      "cost": {
        "food": 90,
        "wood": 90,
        "stone": 60,
        "iron": 35,
        "gold": 75,
        "coal": 25
      },
      "requirements": []
    },
    "tech_iron_plow": {
      "id": "tech_iron_plow",
      "name": "რკინის გუთანი",
      "description": "აჩქარებს ფერმიდან საჭმლის მოსავლის აღებას.",
      "buildingModuleId": "farm",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 10,
      "value": 25,
      "effectKind": "farm_gather_percent",
      "cost": {
        "food": 50,
        "wood": 60,
        "stone": 0,
        "iron": 25,
        "gold": 10,
        "coal": 0
      },
      "requirements": []
    },
    "tech_stirrups": {
      "id": "tech_stirrups",
      "name": "რკინის უზანგი",
      "description": "ზრდის მხედრების გადაადგილების სიჩქარეს.",
      "buildingModuleId": "cavalry_barracks",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 12,
      "value": 15,
      "effectKind": "cavalry_speed_percent",
      "cost": {
        "food": 70,
        "wood": 30,
        "stone": 0,
        "iron": 35,
        "gold": 35,
        "coal": 15
      },
      "requirements": []
    },
    "tech_infantry_drill": {
      "id": "tech_infantry_drill",
      "name": "სპას საბრძოლო წყობა",
      "description": "აძლიერებს ქვეითი სპას შეტევას.",
      "buildingModuleId": "infantry_barracks",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 12,
      "value": 18,
      "effectKind": "infantry_attack_percent",
      "cost": {
        "food": 60,
        "wood": 20,
        "stone": 0,
        "iron": 35,
        "gold": 30,
        "coal": 10
      },
      "requirements": []
    },
    "tech_fletching": {
      "id": "tech_fletching",
      "name": "ფოლადის ისრისპირები",
      "description": "ზრდის მშვილდოსნებისა და მეარბალეტეების შეტევას.",
      "buildingModuleId": "archer_barracks",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 12,
      "value": 18,
      "effectKind": "ranged_attack_percent",
      "cost": {
        "food": 50,
        "wood": 70,
        "stone": 0,
        "iron": 30,
        "gold": 25,
        "coal": 10
      },
      "requirements": []
    },
    "tech_deep_shafts": {
      "id": "tech_deep_shafts",
      "name": "ღრმა შახტის გამაგრება",
      "description": "ზრდის ყველა მაღაროს მოპოვების სიჩქარეს.",
      "buildingModuleId": "smithy",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 12,
      "value": 25,
      "effectKind": "mine_output_percent",
      "cost": {
        "food": 30,
        "wood": 100,
        "stone": 40,
        "iron": 30,
        "gold": 20,
        "coal": 20
      },
      "requirements": []
    },
    "tech_architecture": {
      "id": "tech_architecture",
      "name": "ქართული ხუროთმოძღვრება",
      "description": "აჩქარებს ყველა შენობის მშენებლობას.",
      "buildingModuleId": "academy",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 14,
      "value": 25,
      "effectKind": "build_speed_percent",
      "cost": {
        "food": 60,
        "wood": 110,
        "stone": 90,
        "iron": 20,
        "gold": 45,
        "coal": 15
      },
      "requirements": []
    },
    "tech_chainmail_armor": {
      "id": "tech_chainmail_armor",
      "name": "ჯაჭვის პერანგის გამოჭედვა",
      "description": "ზრდის ყველა იუნიტის თავდაცვას.",
      "buildingModuleId": "smithy",
      "requiredBuildingLevel": 2,
      "researchTimeSec": 14,
      "value": 20,
      "effectKind": "defense_percent",
      "cost": {
        "food": 50,
        "wood": 0,
        "stone": 0,
        "iron": 60,
        "gold": 35,
        "coal": 45
      },
      "requirements": []
    },
    "tech_stone_bridges": {
      "id": "tech_stone_bridges",
      "name": "ქვის ხიდების არქიტექტურა",
      "description": "ხსნის მრავალთაღიანი ქვის ხიდების აშენებას და ხის ხიდების ქვაზე გადაყვანას.",
      "buildingModuleId": "academy",
      "requiredBuildingLevel": 1,
      "researchTimeSec": 15,
      "value": 1,
      "effectKind": "stone_bridges",
      "cost": {
        "food": 40,
        "wood": 60,
        "stone": 120,
        "iron": 20,
        "gold": 80,
        "coal": 10
      },
      "requirements": []
    }
  },
  "modifiers": {
    "smithyAttackBonusPercent": 0,
    "smithyDefenseBonusPercent": 0,
    "smithyMaxStacks": 0,
    "extraWorkerBuildSpeedPercent": 45,
    "mineOnDepositBonusPercent": 60,
    "mineOutputBonusPerLevelPercent": 50,
    "farmAdjacentHallBonusPercent": 20,
    "defenseMitigationPercentPerPoint": 3,
    "maxDefenseMitigationPercent": 65,
    "minimumDamage": 2,
    "bulkBuildingCostIncreasePercent": 150,
    "gatherVillageBonusPercent": 15
  },
  "factions": {
    "playerHouseColors": [
      "#9E2A2B",
      "#2B59C3",
      "#2E7D32",
      "#C89B3C",
      "#7B3E98",
      "#0F766E"
    ],
    "ownColor": "#22C55E",
    "allyColor": "#2563EB",
    "enemyColor": "#DC2626",
    "neutralColor": "#A8A29E",
    "allyFactionName": "მოკავშირე სამთავრო",
    "enemyFactionName": "მტრის გარნიზონი",
    "neutralFactionName": "ნეიტრალური"
  }
} as const;
