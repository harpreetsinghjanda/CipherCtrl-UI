import { CognitoIdentityProviderClient, DescribeUserPoolClientCommand } from '@aws-sdk/client-cognito-identity-provider'
import { CreateSecretCommand, DescribeSecretCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { pathToFileURL } from 'node:url'

export async function ensureSecret(cognito, secrets, { name, poolId, clientId }) {
  async function describe() {
    const result = await secrets.send(new DescribeSecretCommand({ SecretId: name }))
    if (result.DeletedDate || !result.ARN || !result.Tags?.some(tag => tag.Key === 'CognitoClientId' && tag.Value === clientId)) {
      throw new Error('ExistingSecretConflict')
    }
    return result.ARN
  }

  try {
    return await describe()
  } catch (error) {
    if (error.name !== 'ResourceNotFoundException') throw error
  }

  const { UserPoolClient } = await cognito.send(new DescribeUserPoolClientCommand({ UserPoolId: poolId, ClientId: clientId }))
  if (!UserPoolClient?.ClientSecret) throw new Error('CognitoClientSecretUnavailable')

  try {
    const result = await secrets.send(new CreateSecretCommand({
      Name: name,
      Description: 'Confidential app client secret for the original CipherCtrl Cognito pilot',
      SecretString: UserPoolClient.ClientSecret,
      Tags: [{ Key: 'CognitoClientId', Value: clientId }],
    }))
    if (!result.ARN) throw new Error('SecretArnUnavailable')
    return result.ARN
  } catch (error) {
    if (error.name !== 'ResourceExistsException') throw error
    return describe()
  }
}

async function main() {
  const [region, stackName, profile] = process.argv.slice(2)
  const { pilotCognito, pilotIssuer } = (await import('../dist/deploy/pilot-bff/src/cognito-smoke.js')).default
  const options = { region, ...(profile && { profile }) }
  const cognito = new CognitoIdentityProviderClient(options)
  const secrets = new SecretsManagerClient(options)
  try {
    const arn = await ensureSecret(cognito, secrets, {
      name: `cipherctrl/${stackName}/original-cognito-client`,
      poolId: new URL(pilotIssuer).pathname.slice(1),
      clientId: pilotCognito.clientId,
    })
    console.log(arn)
  } finally {
    cognito.destroy()
    secrets.destroy()
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    const reason = error.name === 'Error' ? ({
      ExistingSecretConflict: 'The generated secret name is taken or pending deletion. Supply an existing secret ARN or resolve the conflict.',
      CognitoClientSecretUnavailable: 'Cognito did not return the original app client secret.',
      SecretArnUnavailable: 'Secrets Manager did not return the new secret ARN.',
    })[error.message] : error.name
    console.error('Could not prepare the original Cognito secret.' + (reason ? ' ' + reason : ''))
    process.exitCode = 1
  })
}

