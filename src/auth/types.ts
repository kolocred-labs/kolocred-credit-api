import "fastify";

export interface AuthInfo {
  account: string;
  isLender: boolean;
}

declare module "fastify" {
  interface FastifyRequest {
    auth?: AuthInfo;
  }
}
