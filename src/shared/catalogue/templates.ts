/**
 * Ready-made stacks (§9 — an empty state should be an invitation).
 *
 * Ten combinations people actually run locally. A template is nothing more than a set of
 * catalogue ids: picking one drops those blocks onto the canvas with their defaults, fully
 * editable afterwards. Nothing is created until the wizard is told to build.
 */
export interface StackTemplate {
  readonly id: string
  readonly name: string
  readonly descriptionKey: string
  readonly serviceIds: readonly string[]
}

export const TEMPLATES: readonly StackTemplate[] = [
  {
    id: 'lamp',
    name: 'LAMP',
    descriptionKey: 'wizard.templates.lamp',
    serviceIds: ['php', 'mysql', 'phpmyadmin']
  },
  {
    id: 'php-full',
    name: 'PHP full stack',
    descriptionKey: 'wizard.templates.php-full',
    serviceIds: ['apache', 'mysql', 'phpmyadmin', 'redis', 'elasticsearch', 'rabbitmq']
  },
  {
    id: 'wordpress',
    name: 'WordPress',
    descriptionKey: 'wizard.templates.wordpress',
    serviceIds: ['wordpress', 'mysql', 'phpmyadmin']
  },
  {
    id: 'node-api',
    name: 'Node API',
    descriptionKey: 'wizard.templates.node-api',
    serviceIds: ['node', 'postgres', 'redis']
  },
  {
    id: 'postgres-admin',
    name: 'PostgreSQL + pgAdmin',
    descriptionKey: 'wizard.templates.postgres-admin',
    serviceIds: ['postgres', 'pgadmin']
  },
  {
    id: 'mongo',
    name: 'MongoDB + Express',
    descriptionKey: 'wizard.templates.mongo',
    serviceIds: ['mongodb', 'mongo-express']
  },
  {
    id: 'elastic',
    name: 'Elastic stack',
    descriptionKey: 'wizard.templates.elastic',
    serviceIds: ['elasticsearch', 'kibana']
  },
  {
    id: 'queue',
    name: 'Queue worker',
    descriptionKey: 'wizard.templates.queue',
    serviceIds: ['rabbitmq', 'redis', 'node']
  },
  {
    id: 'observability',
    name: 'Observability',
    descriptionKey: 'wizard.templates.observability',
    serviceIds: ['prometheus', 'grafana']
  },
  {
    id: 'dev-tools',
    name: 'Dev tooling',
    descriptionKey: 'wizard.templates.dev-tools',
    serviceIds: ['mailpit', 'minio', 'adminer', 'postgres']
  }
]
