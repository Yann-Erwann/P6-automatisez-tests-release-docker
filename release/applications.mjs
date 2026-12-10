const APPLICATIONS = {
  angular: {
    id: 'angular',
    title: 'Olympic Participation Tracker',
    tagPrefix: 'olympic',
    paths: ['front/', 'docker/olympic/'],
    manifest: 'front/package.json',
    images: [
      {name: 'olympic-games', digestEnv: 'RELEASE_IMAGE_DIGEST', report: 'angular'}
    ]
  },
  'spring-boot': {
    id: 'spring-boot',
    title: 'Workshop Organizer Web API',
    tagPrefix: 'workshop',
    paths: ['back/', 'docker/workshop/'],
    manifest: 'back/build.gradle',
    images: [
      {name: 'workshop-organizer', digestEnv: 'RELEASE_IMAGE_DIGEST', report: 'spring-boot'},
      {name: 'workshop-postgres', digestEnv: 'RELEASE_POSTGRES_DIGEST', report: 'postgres'}
    ]
  }
};

export function applicationFor(id) {
  const application = APPLICATIONS[id];
  if (!application) {
    throw new Error(`Unknown release application: ${id}`);
  }
  return application;
}

export function semanticVersion(value) {
  return typeof value === 'string'
    && /^(0|[1-9][0-9]*)[.](0|[1-9][0-9]*)[.](0|[1-9][0-9]*)(?:-(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)(?:[.](?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?(?:[+][0-9A-Za-z-]+(?:[.][0-9A-Za-z-]+)*)?$/.test(value);
}

export function digest(value) {
  return typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value);
}
