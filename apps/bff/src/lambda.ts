import awsLambdaFastify from '@fastify/aws-lambda';
import type { APIGatewayProxyEventV2, Context } from 'aws-lambda';
import type { FastifyInstance } from 'fastify';
import { buildBff } from './app';
import { loadStandardBffConfig } from './config';

export function createLambdaHandler(app: FastifyInstance) {
  return awsLambdaFastify<APIGatewayProxyEventV2>(app, {
    decorateRequest: false,
    serializeLambdaArguments: false,
    parseCommaSeparatedQueryParams: false,
  });
}

let proxy: ReturnType<typeof createLambdaHandler> | undefined;

export async function handler(event: APIGatewayProxyEventV2, context: Context) {
  proxy ??= createLambdaHandler(buildBff(loadStandardBffConfig(process.env)));
  return proxy(event, context);
}
