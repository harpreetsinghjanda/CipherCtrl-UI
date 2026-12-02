import { DeleteItemCommand, GetItemCommand, PutItemCommand, UpdateItemCommand, type AttributeValue, type DynamoDBClient } from '@aws-sdk/client-dynamodb';
import type { CognitoTransaction, CognitoTransactionStore } from './cognito-transaction';
import type { LiveSession, LiveSessionStore } from './live-session';

const text = (S: string): AttributeValue => ({ S });
const number = (value: number): AttributeValue => ({ N: String(value) });
const ttl = (epochMs: number) => number(Math.ceil(epochMs / 1000));
const key = (kind: string, id: string) => ({ pk: text(kind + '#' + id) });
const conditional = (error: unknown) => error instanceof Error && error.name === 'ConditionalCheckFailedException';

export function createDynamoAuthStores(client: Pick<DynamoDBClient, 'send'>, TableName: string) {
  const transactions: CognitoTransactionStore = {
    async create(id, transaction) {
      await client.send(new PutItemCommand({
        TableName, Item: { ...key('login', id), payload: text(JSON.stringify(transaction)), ttl: ttl(transaction.expiresAt) },
        ConditionExpression: 'attribute_not_exists(pk)',
      }));
    },
    async consume(id) {
      const result = await client.send(new DeleteItemCommand({
        TableName, Key: key('login', id), ReturnValues: 'ALL_OLD',
      }));
      const payload = result.Attributes?.['payload']?.S;
      return payload ? JSON.parse(payload) as CognitoTransaction : undefined;
    },
  };
  const sessions: LiveSessionStore = {
    async create(id, session) {
      await client.send(new PutItemCommand({
        TableName, Item: {
          ...key('session', id), payload: text(JSON.stringify(session)), csrf: text(session.csrfToken),
          expiresAt: number(session.expiresAt), hardExpiry: number(session.hardExpiry), ttl: ttl(session.expiresAt),
        },
        ConditionExpression: 'attribute_not_exists(pk)',
      }));
    },
    async touch(id, now, idleMs) {
      const Key = key('session', id);
      for (let attempt = 0; attempt < 3; attempt++) {
        const current = await client.send(new GetItemCommand({ TableName, Key, ConsistentRead: true }));
        const payload = current.Item?.['payload']?.S;
        const previous = Number(current.Item?.['expiresAt']?.N);
        const hard = Number(current.Item?.['hardExpiry']?.N);
        if (!payload || !(previous > now && hard > now)) return undefined;
        const next = Math.min(hard, now + idleMs);
        if (next <= previous) return { ...JSON.parse(payload) as LiveSession, expiresAt: previous };
        try {
          await client.send(new UpdateItemCommand({
            TableName, Key,
            UpdateExpression: 'SET expiresAt = :next, #ttl = :ttl',
            ConditionExpression: 'expiresAt = :previous AND expiresAt > :now AND hardExpiry = :hard',
            ExpressionAttributeNames: { '#ttl': 'ttl' },
            ExpressionAttributeValues: {
              ':previous': number(previous), ':next': number(next), ':now': number(now), ':hard': number(hard), ':ttl': ttl(next),
            },
          }));
          return { ...JSON.parse(payload) as LiveSession, expiresAt: next };
        } catch (error) {
          if (!conditional(error)) throw error;
        }
      }
      throw new Error('Concurrent session update could not be confirmed.');
    },
    async revoke(id, csrfToken) {
      try {
        await client.send(new DeleteItemCommand({
          TableName, Key: key('session', id), ConditionExpression: 'csrf = :csrf',
          ExpressionAttributeValues: { ':csrf': text(csrfToken) },
        }));
        return true;
      } catch (error) {
        if (conditional(error)) return false;
        throw error;
      }
    },
  };
  return { transactions, sessions };
}
