import { readFileSync } from 'node:fs'
import cedar from '@cedar-policy/cedar-wasm/nodejs'

const policyFile = new URL('../policies/access.cedar', import.meta.url)
const policies = { staticPolicies: readFileSync(policyFile, 'utf8') }
if (cedar.checkParsePolicySet(policies).type !== 'success') {
  throw new Error('Invalid Cedar policy in policies/access.cedar')
}

export function isAllowed(role, action) {
  if (!role) return false
  const result = cedar.isAuthorized({
    principal: { type: 'Role', id: role },
    action: { type: 'Action', id: action },
    resource: { type: 'Board', id: 'delhi' },
    context: {},
    entities: [],
    policies
  })
  return result.type === 'success' &&
    result.response.decision === 'allow' &&
    result.response.diagnostics.errors.length === 0
}

export function authorize(action) {
  return (req, res, next) => {
    const role = res.locals.user?.role
    res.set('Cache-Control', 'no-store')
    if (!isAllowed(role, action)) {
      return res.status(403).json({
        code: 'FORBIDDEN',
        message: 'This action is unavailable for this account.'
      })
    }
    res.locals.role = role
    next()
  }
}
