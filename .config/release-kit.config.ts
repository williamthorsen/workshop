import { defineConfig } from '@williamthorsen/release-kit/config';

const config = defineConfig({
  releaseNotes: {
    shouldInjectIntoReadme: true,
  },
  repoLabels: {
    extends: ['common'],
    labels: {
      'scope:root': { color: '00ff96', description: '' },
      'scope:atlassian-tools': { color: '00ff96', description: '' },
      'scope:aws-tools': { color: '00ff96', description: '' },
      'scope:chrome-tools': { color: '00ff96', description: '' },
      'scope:compositor': { color: '00ff96', description: '' },
      'scope:decision-tools': { color: '00ff96', description: '' },
      'scope:demo-tools': { color: '00ff96', description: '' },
      'scope:git-tools': { color: '00ff96', description: '' },
      'scope:image-tools': { color: '00ff96', description: '' },
      'scope:launchd-agent': { color: '00ff96', description: '' },
      'scope:memex': { color: '00ff96', description: '' },
      'scope:memex-ingest': { color: '00ff96', description: '' },
      'scope:nodejs-tools': { color: '00ff96', description: '' },
      'scope:npm-tools': { color: '00ff96', description: '' },
      'scope:overlay': { color: '00ff96', description: '' },
      'scope:readyup': { color: '00ff96', description: '' },
      'scope:repo-tools': { color: '00ff96', description: '' },
      'scope:secret-tools': { color: '00ff96', description: '' },
      'scope:systemd-service': { color: '00ff96', description: '' },
      'scope:tank-redis': { color: '00ff96', description: '' },
    },
  },
});

export default config;
