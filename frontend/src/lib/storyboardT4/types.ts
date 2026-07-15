export type T4SourceType = '动作' | '对白' | '转场';

export type T4RawShot = {
  id: string;
  index: number;
  sceneRef: string;
  sourceType: T4SourceType;
  content: string;
  character?: string;
  dialogue?: string;
  rhythmHint: string;
};

export type T4CharacterProfile = {
  id?: string;
  name: string;
  appearance?: string;
  anchors?: string;
  note?: string;
  linkedAssetId?: string;
};

export type T4SceneSetup = {
  id?: string;
  name: string;
  intExt?: string;
  time?: string;
  layout?: string;
  anchors?: string;
  linkedAssetId?: string;
};

export type T4StyleTable = Record<string, { tendency?: string; locked?: boolean } | string | undefined>;

export type T4UpstreamContext = {
  projectTitle?: string;
  styleName?: string;
  styleTable?: T4StyleTable;
  worldview?: string;
  logicRules?: string;
  propsSetting?: string;
  characterSetting?: string;
  storyOutline?: string;
  scriptText?: string;
  videoType?: string;
};

export type T4ShotBasis = {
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
  expert: '分镜依据专家';
};

export type T4ShotContext = {
  shot: T4RawShot;
  index: number;
  allShots: T4RawShot[];
  prev?: T4RawShot;
  next?: T4RawShot;
  characters: T4CharacterProfile[];
  scenes: T4SceneSetup[];
  upstream: T4UpstreamContext;
};

export type T4PreAnalysis = {
  plotNode: string;
  necessity: string;
  informationType: string;
  coreInformation: string;
  secondaryInformation: string[];
  surfaceEvent: string;
  deepMeaning: string;
  keepReason: string;
};

export type T4ShotTask = {
  narrativeAesthetic: string;
  mainTask: string;
  secondaryTasks: string[];
  narrativeViewpoint: string;
  shotInterest: string;
  shotSpaceTendency: string;
};

export type T4CharacterCore = {
  characterCore: string;
  goalEmotion: string;
  names: string[];
};

export type T4Continuity = {
  scene?: T4SceneSetup;
  spaceConsistency: string;
  blockingConsistency: string;
  elements: string;
};
