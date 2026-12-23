// Starts one in-memory MongoDB for the whole test run. In CI the binary is
// downloaded by mongodb-memory-server; locally MONGOMS_SYSTEM_BINARY may point
// at an installed mongod.
import { MongoMemoryServer } from 'mongodb-memory-server';

let server;

export async function setup({ provide }) {
  if (process.env.TEST_MONGODB_URI) {
    provide('mongoUri', process.env.TEST_MONGODB_URI);
    return;
  }
  server = await MongoMemoryServer.create();
  provide('mongoUri', server.getUri());
}

export async function teardown() {
  if (server) await server.stop();
}
