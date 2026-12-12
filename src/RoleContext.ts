import { createContext, useContext } from 'react'
import type { TeamId } from './types'

/**
 * Admins edit everything; a captain only fills their own team's line-up.
 * `editor` is the blog admin, read from app_metadata (which only SQL can set),
 * unlike `admin`, which still comes from user_metadata.
 */
export type Role = { admin: boolean; team: TeamId | null; editor: boolean }

export const RoleCtx = createContext<Role>({ admin: false, team: null, editor: false })
export const useIsAdmin = () => useContext(RoleCtx).admin
/** The team this session captains, or null for admins and viewers. */
export const useCaptainTeam = () => useContext(RoleCtx).team
export const useIsEditor = () => useContext(RoleCtx).editor
