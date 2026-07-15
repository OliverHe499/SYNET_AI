export type OrganizerRawShot = {
  id: string;
  index: number;
  sceneRef: string;
  sourceType: '动作' | '对白' | '转场';
  content: string;
  character?: string;
  dialogue?: string;
  rhythmHint: string;
};

export type OrganizerBasis = {
  rawShotId: string;
  task_aesthetic?: string;
  task_main?: string;
  character_core?: string;
  character_goal_emotion?: string;
  space_consistency?: string;
  blocking_consistency?: string;
  plot_node?: string;
  core_information?: string;
  elements?: string;
  narrative_viewpoint?: string;
  shot_interest?: string;
};

export type OrganizerCharacter = {
  name: string;
  appearance?: string;
  anchors?: string;
  note?: string;
};

export type OrganizerScene = {
  name: string;
  intExt?: string;
  time?: string;
  layout?: string;
  anchors?: string;
};

export type OrganizerStyleTable = {
  styleName?: string;
  style_words?: { genre?: string; era?: string; textures?: string[]; reference?: string };
  type_tone?: { genre?: string; tone?: string; targetEmotion?: string; voice?: string; theme?: string; reference?: string };
  composition?: { tendency?: string };
  shot_scale?: { tendency?: string };
  color?: { tone?: string };
  lighting?: { tendency?: string };
  artDirection?: { tendency?: string };
  vfx?: { tendency?: string };
  quality?: { tendency?: string };
  rhythm?: { speed?: string; beat?: string; keyPoint?: string; turn?: string };
  camera?: { tendency?: string };
  cut?: { tendency?: string };
  sound?: { tendency?: string };
  performance?: { tendency?: string };
  production?: { videoType?: string; aspectRatio?: string };
  redlines?: string[];
};

export type OrganizationDecision =
  | '保留一镜'
  | '拆成多镜'
  | '补空镜'
  | '补反应镜'
  | '合并运动镜';

export type OrganizationPlan = {
  rawShotId: string;
  decision: OrganizationDecision;
  reason: string;
  stylePolicy: string;
  outputCount: number;
  mergeWithNext?: boolean;
  mergeText?: string;
  mainShotKind?: OrganizedShotContent['shotKind'];
};

export type OrganizedShotContent = {
  id: string;
  index: number;
  rawShotId: string;
  basisRef: string;
  shotKind: '叙事镜' | '空镜' | '反应镜' | '物件镜' | '艺术化表达镜' | '其他';
  content: string;
  splitReason: string;
  assetNeeds: string[];
  organizationDecision?: string;
  organizationReason?: string;
  organizationExpert?: '镜头组织专家';
  expert: '分镜切分专家';
};

export type OrganizerContext = {
  rawShots: OrganizerRawShot[];
  bases: OrganizerBasis[];
  characters: OrganizerCharacter[];
  scenes: OrganizerScene[];
  styleTable?: OrganizerStyleTable;
};
