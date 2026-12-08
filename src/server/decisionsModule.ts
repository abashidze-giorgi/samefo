import { GoogleGenAI } from '@google/genai';
import type { CouncilEvaluationResult } from '../core/types.ts';

const PRIORITY_LABELS: Record<string, string> = {
  build_samamasakhliso: 'აშენე დარბაზი',
  gather_wood_stone: 'გაგზავნე გლეხები ხისა და ქვის მოსაპოვებლად',
  build_farm: 'აშენე ფერმა საჭმლის წარმოებისთვის',
  build_mine: 'აშენე მაღარო მადნისა და ქვის მოსაპოვებლად',
  build_smithy: 'აშენე სამჭედლო იარაღისა და ჯარისთვის',
  train_workers: 'გამოუშვი დამატებითი გლეხები',
  train_army: 'გაწვრთენი მეომრები (ხმალოსანი, მშვილდოსანი, მხედარი)',
  launch_attack: 'გადადი შეტევაზე სტრატეგიულ პოზიციებზე',
};

const STRONGHOLD_RUBRIC = [
  'დაუცველი საწყისი ბანაკი — შენობებისა და ჯარის გარეშე.',
  'ჩამოყალიბების ეტაპი — სოფლის დარბაზი და საბაზისო შეგროვება.',
  'მზარდი ეკონომიკა — მოქმედი ფერმა და მაღარო, სუსტი თავდაცვა.',
  'გამაგრებული ფეოდალური სამფლობელო — სამჭედლო და მზა რაზმი.',
  'უძლეველი საქართველოს სამთავრო — ძლიერი ეკონომიკა და არმია.',
];

function getDecisionsClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY არ არის კონფიგურირებული სერვერზე.');
  }
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

export interface EvaluateEstatePayload {
  mode: 'play' | 'editor';
  playerName: string;
  resources: Record<string, number>;
  buildings: Record<string, number>;
  units: Record<string, number>;
  enemyUnitsCount: number;
  enemyBuildingsCount: number;
  onlinePlayersCount: number;
  mapPermanentElementsCount: number;
}

export async function evaluateEstateWithDecisionsApi(
  payload: EvaluateEstatePayload,
): Promise<CouncilEvaluationResult> {
  const decisionsAi = getDecisionsClient();

  const serializedInput = JSON.stringify(payload);

  const result = await decisionsAi.decisions.create({
    model: 'gemini-decision-1',
    input: [
      {
        type: 'text',
        text: `Medieval Georgian RTS ("Feodalebi") state snapshot (Cossacks-style progression: 0 buildings & 3 workers start -> Samamasakhliso -> Farm & Mine -> Smithy & Army).\n${serializedInput}`,
      },
    ],
    questions: {
      defense_ready: {
        type: 'noul',
        instructions:
          'Based on `units`, `buildings`, and `enemyUnitsCount`, is this feudal estate ready to defend against an attack right now?',
        criteria: {
          true_description:
            'Has combat units (swordsman, archer, or cavalry) and smithy/buildings sufficient to resist enemy units.',
          false_description:
            'Has only workers or very few combat units compared to threats, or no military infrastructure yet.',
        },
      },
      economy_balanced: {
        type: 'noul',
        instructions:
          'Based on `resources` (food, wood, stone, iron, gold, coal) and `buildings` (samamasakhliso, farm, mine), is the estate economy sustainably balanced?',
        criteria: {
          true_description:
            'Has active core buildings (samamasakhliso, farm, mine) or steady supply across food, wood, stone, iron, gold, and coal.',
          false_description:
            'Missing essential economy buildings or severely depleted in wood/food/minerals needed to progress.',
        },
      },
      next_priority: {
        type: 'choice',
        instructions:
          'What is the single best immediate strategic next step for this feudal lord?',
        criteria: {
          build_samamasakhliso:
            'Player has 0 samamasakhliso halls and should establish their main village hall first.',
          gather_wood_stone:
            'Player lacks wood or stone needed to build their next key structure.',
          build_farm:
            'Player has samamasakhliso but needs food production from a farm.',
          build_mine:
            'Player has samamasakhliso but lacks stone, iron, gold, or coal production from a mine.',
          build_smithy:
            'Player has core economy (hall, farm, mine) and should build a smithy to unlock warriors.',
          train_workers:
            'Player has a hall but very few workers (< 5) to gather and construct quickly.',
          train_army:
            'Player has a smithy and resources and should train swordsmen, archers, or cavalry.',
          launch_attack:
            'Player already has a strong army and smithy bonuses ready to attack enemy garrisons or rivals.',
        },
      },
      stronghold_score: {
        type: 'score',
        instructions:
          'Rate the overall strategic strength and development tier of this feudal estate on the 5-level rubric.',
        criteria: STRONGHOLD_RUBRIC,
      },
    },
  });

  if (!result.answers) {
    throw new Error('სავაზირეო შეფასება ვერ დაბრუნდა (ცარიელი პასუხი Decisions API-დან).');
  }

  const defenseAns = result.answers.defense_ready;
  const econAns = result.answers.economy_balanced;
  const priorityAns = result.answers.next_priority;
  const scoreAns = result.answers.stronghold_score;

  if (
    defenseAns?.type !== 'noul' ||
    econAns?.type !== 'noul' ||
    priorityAns?.type !== 'choice' ||
    scoreAns?.type !== 'score'
  ) {
    throw new Error('Decisions API-დან არასრული სტრუქტურა დაბრუნდა.');
  }

  const topLevelEntry = Object.entries(scoreAns.probabilities).sort(
    ([, a], [, b]) => b - a,
  )[0];
  const topIndex = topLevelEntry?.[0] ?? '0';

  return {
    defenseReady: {
      probability: defenseAns.noul,
      confidence: defenseAns.confidence,
    },
    economyBalanced: {
      probability: econAns.noul,
      confidence: econAns.confidence,
    },
    nextPriority: {
      choice: priorityAns.choice,
      label: PRIORITY_LABELS[priorityAns.choice] ?? priorityAns.choice,
      confidence: priorityAns.confidence,
      probabilities: priorityAns.probabilities,
    },
    strongholdScore: {
      score: scoreAns.score,
      maxScore: STRONGHOLD_RUBRIC.length - 1,
      normalized: scoreAns.score / (STRONGHOLD_RUBRIC.length - 1),
      topLabel: scoreAns.legend[topIndex] ?? STRONGHOLD_RUBRIC[0],
      confidence: scoreAns.confidence,
      legend: scoreAns.legend,
    },
    evaluatedAt: Date.now(),
  };
}
