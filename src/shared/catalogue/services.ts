import type { RestartPolicy, ServiceCategory } from '../types/stack'

/**
 * The bundled service catalogue (§7 — power without surprises).
 *
 * Every block here is a service someone would actually assemble a stack from, with
 * defaults that start on the first try: a pinned major tag rather than `latest`, the ports
 * the image really listens on, the environment it refuses to boot without, and a named
 * volume wherever the container writes data worth keeping.
 *
 * Product names are proper nouns and are not translated; the one-line description is.
 */

export interface CatalogueEnv {
  readonly key: string
  /**
   * May reference another service by id as `{{id}}`; the wizard substitutes the container
   * name once both are in the stack, which is how phpMyAdmin finds its database.
   */
  readonly value: string
  /** Masked in the UI, never logged (§8). */
  readonly secret?: boolean
  /** The image will not start without it, so the wizard refuses to build until it is set. */
  readonly required?: boolean
  /** Offer to generate a strong value rather than shipping a guessable default. */
  readonly generate?: boolean
}

export interface CataloguePort {
  readonly containerPort: number
  /** Suggested host port. Omitted for services that only other containers should reach. */
  readonly hostPort?: number
  readonly protocol?: 'tcp' | 'udp'
}

export interface CatalogueVolume {
  readonly name: string
  readonly containerPath: string
}

export interface CatalogueService {
  readonly id: string
  readonly name: string
  readonly category: ServiceCategory
  readonly image: string
  readonly tag: string
  readonly descriptionKey: string
  readonly ports: readonly CataloguePort[]
  readonly env: readonly CatalogueEnv[]
  readonly volumes: readonly CatalogueVolume[]
  /** Services this one is useless without; the wizard offers to add them too. */
  readonly requires?: readonly string[]
  readonly restart?: RestartPolicy
}

const description = (id: string): string => `wizard.catalogue.${id}`

export const CATALOGUE: readonly CatalogueService[] = [
  /* ----------------------------------------------------------------- web / runtime */
  {
    id: 'apache',
    name: 'Apache HTTP Server',
    category: 'web',
    image: 'httpd',
    tag: '2.4',
    descriptionKey: description('apache'),
    ports: [{ containerPort: 80, hostPort: 8080 }],
    env: [],
    volumes: [{ name: 'htdocs', containerPath: '/usr/local/apache2/htdocs' }]
  },
  {
    id: 'nginx',
    name: 'nginx',
    category: 'web',
    image: 'nginx',
    tag: '1.27',
    descriptionKey: description('nginx'),
    ports: [{ containerPort: 80, hostPort: 8081 }],
    env: [],
    volumes: [{ name: 'html', containerPath: '/usr/share/nginx/html' }]
  },
  {
    id: 'php',
    name: 'PHP + Apache',
    category: 'runtime',
    image: 'php',
    tag: '8.3-apache',
    descriptionKey: description('php'),
    ports: [{ containerPort: 80, hostPort: 8082 }],
    env: [],
    volumes: [{ name: 'app', containerPath: '/var/www/html' }]
  },
  {
    id: 'node',
    name: 'Node.js',
    category: 'runtime',
    image: 'node',
    tag: '22-alpine',
    descriptionKey: description('node'),
    ports: [{ containerPort: 3000, hostPort: 3000 }],
    env: [{ key: 'NODE_ENV', value: 'development' }],
    volumes: [{ name: 'app', containerPath: '/usr/src/app' }]
  },
  {
    id: 'wordpress',
    name: 'WordPress',
    category: 'web',
    image: 'wordpress',
    tag: '6',
    descriptionKey: description('wordpress'),
    ports: [{ containerPort: 80, hostPort: 8083 }],
    env: [
      { key: 'WORDPRESS_DB_HOST', value: '{{mysql}}' },
      { key: 'WORDPRESS_DB_USER', value: 'wordpress' },
      { key: 'WORDPRESS_DB_PASSWORD', value: '', secret: true, required: true, generate: true },
      { key: 'WORDPRESS_DB_NAME', value: 'wordpress' }
    ],
    volumes: [{ name: 'wp-content', containerPath: '/var/www/html/wp-content' }],
    requires: ['mysql']
  },

  /* -------------------------------------------------------------------- databases */
  {
    id: 'mysql',
    name: 'MySQL',
    category: 'database',
    image: 'mysql',
    tag: '8.4',
    descriptionKey: description('mysql'),
    ports: [{ containerPort: 3306, hostPort: 3306 }],
    env: [
      { key: 'MYSQL_ROOT_PASSWORD', value: '', secret: true, required: true, generate: true },
      { key: 'MYSQL_DATABASE', value: 'app' },
      { key: 'MYSQL_USER', value: 'app' },
      { key: 'MYSQL_PASSWORD', value: '', secret: true, required: true, generate: true }
    ],
    volumes: [{ name: 'data', containerPath: '/var/lib/mysql' }]
  },
  {
    id: 'mariadb',
    name: 'MariaDB',
    category: 'database',
    image: 'mariadb',
    tag: '11.4',
    descriptionKey: description('mariadb'),
    ports: [{ containerPort: 3306, hostPort: 3307 }],
    env: [
      { key: 'MARIADB_ROOT_PASSWORD', value: '', secret: true, required: true, generate: true },
      { key: 'MARIADB_DATABASE', value: 'app' }
    ],
    volumes: [{ name: 'data', containerPath: '/var/lib/mysql' }]
  },
  {
    id: 'postgres',
    name: 'PostgreSQL',
    category: 'database',
    image: 'postgres',
    tag: '17',
    descriptionKey: description('postgres'),
    ports: [{ containerPort: 5432, hostPort: 5432 }],
    env: [
      { key: 'POSTGRES_PASSWORD', value: '', secret: true, required: true, generate: true },
      { key: 'POSTGRES_USER', value: 'app' },
      { key: 'POSTGRES_DB', value: 'app' }
    ],
    volumes: [{ name: 'data', containerPath: '/var/lib/postgresql/data' }]
  },
  {
    id: 'mongodb',
    name: 'MongoDB',
    category: 'database',
    image: 'mongo',
    tag: '8',
    descriptionKey: description('mongodb'),
    ports: [{ containerPort: 27017, hostPort: 27017 }],
    env: [
      { key: 'MONGO_INITDB_ROOT_USERNAME', value: 'root' },
      {
        key: 'MONGO_INITDB_ROOT_PASSWORD',
        value: '',
        secret: true,
        required: true,
        generate: true
      }
    ],
    volumes: [{ name: 'data', containerPath: '/data/db' }]
  },

  /* ------------------------------------------------------------------------ cache */
  {
    id: 'redis',
    name: 'Redis',
    category: 'cache',
    image: 'redis',
    tag: '7-alpine',
    descriptionKey: description('redis'),
    ports: [{ containerPort: 6379, hostPort: 6379 }],
    env: [],
    volumes: [{ name: 'data', containerPath: '/data' }]
  },
  {
    id: 'valkey',
    name: 'Valkey',
    category: 'cache',
    image: 'valkey/valkey',
    tag: '8-alpine',
    descriptionKey: description('valkey'),
    ports: [{ containerPort: 6379, hostPort: 6380 }],
    env: [],
    volumes: [{ name: 'data', containerPath: '/data' }]
  },
  {
    id: 'memcached',
    name: 'Memcached',
    category: 'cache',
    image: 'memcached',
    tag: '1.6-alpine',
    descriptionKey: description('memcached'),
    ports: [{ containerPort: 11211, hostPort: 11211 }],
    env: [],
    volumes: []
  },

  /* ----------------------------------------------------------------------- search */
  {
    id: 'elasticsearch',
    name: 'Elasticsearch',
    category: 'search',
    image: 'elasticsearch',
    tag: '8.15.3',
    descriptionKey: description('elasticsearch'),
    ports: [{ containerPort: 9200, hostPort: 9200 }],
    env: [
      { key: 'discovery.type', value: 'single-node' },
      // Off by default: a local dev node that demands certificates on first boot is the
      // single most common reason this image "does not work".
      { key: 'xpack.security.enabled', value: 'false' },
      { key: 'ES_JAVA_OPTS', value: '-Xms512m -Xmx512m' }
    ],
    volumes: [{ name: 'data', containerPath: '/usr/share/elasticsearch/data' }]
  },
  {
    id: 'opensearch',
    name: 'OpenSearch',
    category: 'search',
    image: 'opensearchproject/opensearch',
    tag: '2',
    descriptionKey: description('opensearch'),
    ports: [{ containerPort: 9200, hostPort: 9201 }],
    env: [
      { key: 'discovery.type', value: 'single-node' },
      { key: 'DISABLE_SECURITY_PLUGIN', value: 'true' },
      { key: 'OPENSEARCH_JAVA_OPTS', value: '-Xms512m -Xmx512m' }
    ],
    volumes: [{ name: 'data', containerPath: '/usr/share/opensearch/data' }]
  },
  {
    id: 'kibana',
    name: 'Kibana',
    category: 'search',
    image: 'kibana',
    tag: '8.15.3',
    descriptionKey: description('kibana'),
    ports: [{ containerPort: 5601, hostPort: 5601 }],
    env: [{ key: 'ELASTICSEARCH_HOSTS', value: 'http://{{elasticsearch}}:9200' }],
    volumes: [],
    requires: ['elasticsearch']
  },

  /* ------------------------------------------------------------------------ queue */
  {
    id: 'rabbitmq',
    name: 'RabbitMQ',
    category: 'queue',
    image: 'rabbitmq',
    tag: '4-management',
    descriptionKey: description('rabbitmq'),
    ports: [
      { containerPort: 5672, hostPort: 5672 },
      { containerPort: 15672, hostPort: 15672 }
    ],
    env: [
      { key: 'RABBITMQ_DEFAULT_USER', value: 'app' },
      { key: 'RABBITMQ_DEFAULT_PASS', value: '', secret: true, required: true, generate: true }
    ],
    volumes: [{ name: 'data', containerPath: '/var/lib/rabbitmq' }]
  },

  /* ------------------------------------------------------------------------ admin */
  {
    id: 'phpmyadmin',
    name: 'phpMyAdmin',
    category: 'admin',
    image: 'phpmyadmin',
    tag: '5',
    descriptionKey: description('phpmyadmin'),
    ports: [{ containerPort: 80, hostPort: 8084 }],
    env: [
      { key: 'PMA_HOST', value: '{{mysql}}' },
      { key: 'PMA_PORT', value: '3306' },
      { key: 'UPLOAD_LIMIT', value: '256M' }
    ],
    volumes: [],
    requires: ['mysql']
  },
  {
    id: 'adminer',
    name: 'Adminer',
    category: 'admin',
    image: 'adminer',
    tag: '4',
    descriptionKey: description('adminer'),
    ports: [{ containerPort: 8080, hostPort: 8085 }],
    env: [{ key: 'ADMINER_DEFAULT_SERVER', value: '{{postgres}}' }],
    volumes: []
  },
  {
    id: 'pgadmin',
    name: 'pgAdmin',
    category: 'admin',
    image: 'dpage/pgadmin4',
    tag: '8',
    descriptionKey: description('pgadmin'),
    ports: [{ containerPort: 80, hostPort: 8086 }],
    env: [
      { key: 'PGADMIN_DEFAULT_EMAIL', value: 'admin@example.com' },
      { key: 'PGADMIN_DEFAULT_PASSWORD', value: '', secret: true, required: true, generate: true }
    ],
    volumes: [{ name: 'data', containerPath: '/var/lib/pgadmin' }],
    requires: ['postgres']
  },
  {
    id: 'mongo-express',
    name: 'Mongo Express',
    category: 'admin',
    image: 'mongo-express',
    tag: '1',
    descriptionKey: description('mongo-express'),
    ports: [{ containerPort: 8081, hostPort: 8087 }],
    env: [
      { key: 'ME_CONFIG_MONGODB_SERVER', value: '{{mongodb}}' },
      { key: 'ME_CONFIG_MONGODB_ADMINUSERNAME', value: 'root' },
      {
        key: 'ME_CONFIG_MONGODB_ADMINPASSWORD',
        value: '',
        secret: true,
        required: true,
        generate: true
      }
    ],
    volumes: [],
    requires: ['mongodb']
  },

  /* ---------------------------------------------------------------------- tooling */
  {
    id: 'mailpit',
    name: 'Mailpit',
    category: 'tooling',
    image: 'axllent/mailpit',
    tag: 'latest',
    descriptionKey: description('mailpit'),
    ports: [
      { containerPort: 1025, hostPort: 1025 },
      { containerPort: 8025, hostPort: 8025 }
    ],
    env: [],
    volumes: []
  },
  {
    id: 'minio',
    name: 'MinIO',
    category: 'tooling',
    image: 'minio/minio',
    tag: 'latest',
    descriptionKey: description('minio'),
    ports: [
      { containerPort: 9000, hostPort: 9002 },
      { containerPort: 9001, hostPort: 9003 }
    ],
    env: [
      { key: 'MINIO_ROOT_USER', value: 'minioadmin' },
      { key: 'MINIO_ROOT_PASSWORD', value: '', secret: true, required: true, generate: true }
    ],
    volumes: [{ name: 'data', containerPath: '/data' }]
  },
  {
    id: 'prometheus',
    name: 'Prometheus',
    category: 'tooling',
    image: 'prom/prometheus',
    tag: 'v3.0.1',
    descriptionKey: description('prometheus'),
    ports: [{ containerPort: 9090, hostPort: 9090 }],
    env: [],
    volumes: [{ name: 'data', containerPath: '/prometheus' }]
  },
  {
    id: 'grafana',
    name: 'Grafana',
    category: 'tooling',
    image: 'grafana/grafana',
    tag: '11',
    descriptionKey: description('grafana'),
    ports: [{ containerPort: 3000, hostPort: 3001 }],
    env: [
      { key: 'GF_SECURITY_ADMIN_PASSWORD', value: '', secret: true, required: true, generate: true }
    ],
    volumes: [{ name: 'data', containerPath: '/var/lib/grafana' }],
    requires: ['prometheus']
  }
]

export const CATALOGUE_BY_ID: ReadonlyMap<string, CatalogueService> = new Map(
  CATALOGUE.map((service) => [service.id, service])
)

export const CATEGORIES: readonly ServiceCategory[] = [
  'web',
  'runtime',
  'database',
  'cache',
  'search',
  'queue',
  'admin',
  'tooling'
]
