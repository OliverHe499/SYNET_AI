export type T6RawShot = {
  id: string;
  index: number;
  sceneRef: string;
  sourceType: string;
  content: string;
  character?: string;
  dialogue?: string;
  rhythmHint?: string;
};

export type T6CharacterProfile = {
  id: string;
  name: string;
  appearance: string;
  anchors: string;
  note?: string;
  linkedAssetId?: string;
};

export type T6SceneSetup = {
  id: string;
  name: string;
  intExt: string;
  time: string;
  layout: string;
  anchors: string;
  linkedAssetId?: string;
};

export type T6ShotBasis = {
  rawShotId: string;
  task_aesthetic: string;
  task_main: string;
  character_core: string;
  character_goal_emotion: string;
  space_consistency: string;
  blocking_consistency: string;
  plot_node: string;
  core_information: string;
  elements: string;
  narrative_viewpoint: string;
  shot_interest: string;
};

export type T6ShotContent = {
  id: string;
  index: number;
  rawShotId: string;
  basisRef: string;
  shotKind: '叙事镜' | '空镜' | '反应镜' | '物件镜' | '艺术化表达镜' | '其他';
  content: string;
  splitReason: string;
  assetNeeds: string[];
};

export type T6StyleTable = {
  style_words?: {
    genre?: string;
    era?: string;
    textures?: string[];
    reference?: string;
  };
  type_tone?: {
    genre?: string;
    tone?: string;
    targetEmotion?: string;
    voice?: string;
    theme?: string;
    reference?: string;
  };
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

export type T6Performance = {
  action: string;
  microExpression: string;
  dialogue: string;
  tone: string;
};

export type T6VisualResult = {
  shotSize: string;
  initFrame: string;
  keyFrame?: string;
  endSpatial: string;
  lighting: string;
  camera: string;
  duration: number;
};

export type T6FinalStoryboardShot = T6VisualResult & {
  shotContentId: string;
  performance: T6Performance;
  finalPrompt: string;
  visualExpert: '视觉设计专家';
  perfExpert: '表演设计专家';
};

export type T6Context = {
  contents: T6ShotContent[];
  rawShots?: T6RawShot[];
  characters?: T6CharacterProfile[];
  scenes?: T6SceneSetup[];
  bases?: T6ShotBasis[];
  styleTable?: T6StyleTable;
  styleName?: string;
  videoType?: string;
  upstream?: {
    projectTitle?: string;
    worldview?: string;
    logicRules?: string;
    propsSetting?: string;
    characterSetting?: string;
    storyOutline?: string;
    scriptText?: string;
  };
};

export type T6ResolvedInputs = {
  content: T6ShotContent;
  rawShot?: T6RawShot;
  basis?: T6ShotBasis;
  characters: T6CharacterProfile[];
  scene?: T6SceneSetup;
  styleText: string;
  videoType: string;
};
