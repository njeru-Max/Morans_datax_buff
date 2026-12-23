
'use server'

import { and, eq, inArray, isNull } from 'drizzle-orm'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import {
  hasDashboardRole,
  requireSessionUser,
} from '@/lib/auth/session'
import { getDb } from '@/lib/db'
import {
  appUsers,
  dataxInstitutionMemberships,
  dataxInstitutions,
  dataxLabChatClears,
  dataxLabMessages,
  dataxLabRooms,
  platformAuditLog,
} from '@/lib/db/schema'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function formText(formData: FormData, key: string) {
  const value = formData.get(key)
  return typeof value === 'string' ? value.trim() : ''
}

export async function createDataXLabRoom(formData: FormData) {
  const user = await requireSessionUser('/data-x/lab')
  const institutionId = formText(formData, 'institutionId')
  const name = formText(formData, 'name')
  const description = formText(formData, 'description')
  const db = getDb()

  if (
    !UUID_PATTERN.test(institutionId) ||
    name.length < 1 ||
    name.length > 100 ||
    description.length > 500
  ) {
    redirect('/data-x/lab?status=invalid-room')
  }

  if (!db) {
    redirect('/data-x/lab?status=database-unavailable')
  }

  const isDataXAdministrator =
    hasDashboardRole(user, 'data_x_admin')

  const outcome = await db.transaction(async (tx) => {
    const [institution] = await tx
      .select({
        id: dataxInstitutions.id,
        status: dataxInstitutions.status,
      })
      .from(dataxInstitutions)
      .where(
        and(
          eq(dataxInstitutions.id, institutionId),
          inArray(dataxInstitutions.status, ['pilot', 'active']), eq(dataxInstitutions.labAccessGranted, true),
        ),
      )
      .limit(1)

    if (!institution) return 'institution-unavailable' as const

    if (!isDataXAdministrator) {
      const [membership] = await tx
        .select({ role: dataxInstitutionMemberships.role })
        .from(dataxInstitutionMemberships)
        .where(
          and(
            eq(dataxInstitutionMemberships.institutionId, institutionId),
            eq(dataxInstitutionMemberships.userId, user.id),
            eq(dataxInstitutionMemberships.status, 'active'),
          ),
        )
        .limit(1)

      if (
        !membership ||
        !['institution_admin', 'programme_lead'].includes(
          membership.role,
        )
      ) {
        return 'access-denied' as const
      }
    }

    const [room] = await tx
      .insert(dataxLabRooms)
      .values({
        institutionId,
        name,
        description,
        createdByUserId: user.id,
        status: 'active',
      })
      .returning({ id: dataxLabRooms.id })

    if (!room) {
      throw new Error('Lab room creation failed.')
    }

    await tx.insert(platformAuditLog).values({
      actorUserId: user.id,
      moduleKey: 'data_x',
      action: 'lab.room.created',
      entityType: 'datax_lab_room',
      entityId: room.id,
      metadata: { institutionId, roomName: name },
    })

    return 'created' as const
  })

  if (outcome === 'access-denied') {
    redirect('/data-x/lab?status=access-denied')
  }

  if (outcome === 'institution-unavailable') {
    redirect('/data-x/lab?status=institution-unavailable')
  }

  revalidatePath('/data-x/lab')
  revalidatePath('/data-x/admin')
  redirect('/data-x/lab?status=room-created')
}


export async function sendDataXLabMessage(formData: FormData) {
  const user = await requireSessionUser('/data-x/lab')
  const roomId = formText(formData, 'roomId')
  const body = formText(formData, 'body')
  const db = getDb()

  if (
    !UUID_PATTERN.test(roomId) ||
    body.length < 1 ||
    body.length > 2000
  ) {
    redirect(`/data-x/lab/rooms/${roomId}?status=invalid-message`)
  }

  if (!db) {
    redirect(`/data-x/lab/rooms/${roomId}?status=database-unavailable`)
  }

  const isGlobalLabAdmin =
    hasDashboardRole(user, 'data_x_admin')

  const outcome = await db.transaction(async (tx) => {
    const [room] = await tx
      .select({
        id: dataxLabRooms.id,
        institutionId: dataxInstitutions.id,
      })
      .from(dataxLabRooms)
      .innerJoin(
        dataxInstitutions,
        eq(dataxLabRooms.institutionId, dataxInstitutions.id),
      )
      .where(
        and(
          eq(dataxLabRooms.id, roomId),
          eq(dataxLabRooms.status, 'active'),
          inArray(dataxInstitutions.status, ['pilot', 'active']), eq(dataxInstitutions.labAccessGranted, true),
        ),
      )
      .limit(1)

    if (!room) return 'room-unavailable' as const

    if (!isGlobalLabAdmin) {
      const [membership] = await tx
        .select({ id: dataxInstitutionMemberships.id })
        .from(dataxInstitutionMemberships)
        .where(
          and(
            eq(
              dataxInstitutionMemberships.institutionId,
              room.institutionId,
            ),
            eq(dataxInstitutionMemberships.userId, user.id),
            eq(dataxInstitutionMemberships.status, 'active'),
          ),
        )
        .limit(1)

      if (!membership) return 'access-denied' as const
    }

    await tx.insert(dataxLabMessages).values({
      roomId: room.id,
      authorUserId: user.id,
      body,
    })

    return 'sent' as const
  })

  if (outcome === 'access-denied') {
    redirect('/data-x/lab?status=access-denied')
  }

  if (outcome === 'room-unavailable') {
    redirect('/data-x/lab?status=room-unavailable')
  }

  revalidatePath(`/data-x/lab/rooms/${roomId}`)
  redirect(`/data-x/lab/rooms/${roomId}?status=message-sent`)
}



export async function updateDataXLabChatDisplayName(formData: FormData) {
  const user = await requireSessionUser('/data-x/lab')
  const displayName = formText(formData, 'displayName')
  const roomId = formText(formData, 'roomId')
  const db = getDb()

  if (
    displayName.length < 1 ||
    displayName.length > 40 ||
    (roomId !== '' && !UUID_PATTERN.test(roomId))
  ) {
    redirect(
      roomId && UUID_PATTERN.test(roomId)
        ? `/data-x/lab/rooms/${roomId}?status=invalid-display-name`
        : '/data-x/lab?status=invalid-display-name',
    )
  }

  if (!db) {
    redirect(
      roomId
        ? `/data-x/lab/rooms/${roomId}?status=database-unavailable`
        : '/data-x/lab?status=database-unavailable',
    )
  }

  if (roomId) {
    const [room] = await db
      .select({
        id: dataxLabRooms.id,
        institutionId: dataxInstitutions.id,
      })
      .from(dataxLabRooms)
      .innerJoin(
        dataxInstitutions,
        eq(dataxLabRooms.institutionId, dataxInstitutions.id),
      )
      .where(
        and(
          eq(dataxLabRooms.id, roomId),
          eq(dataxLabRooms.status, 'active'),
          inArray(dataxInstitutions.status, ['pilot', 'active']), eq(dataxInstitutions.labAccessGranted, true),
        ),
      )
      .limit(1)

    if (!room) {
      redirect('/data-x/lab?status=room-unavailable')
    }

    if (!hasDashboardRole(user, 'data_x_admin')) {
      const [membership] = await db
        .select({ id: dataxInstitutionMemberships.id })
        .from(dataxInstitutionMemberships)
        .where(
          and(
            eq(dataxInstitutionMemberships.institutionId, room.institutionId),
            eq(dataxInstitutionMemberships.userId, user.id),
            eq(dataxInstitutionMemberships.status, 'active'),
          ),
        )
        .limit(1)

      if (!membership) {
        redirect('/data-x/lab?status=access-denied')
      }
    }
  }

  await db
    .update(appUsers)
    .set({
      chatDisplayName: displayName,
      updatedAt: new Date(),
    })
    .where(eq(appUsers.id, user.id))

  revalidatePath('/data-x/lab')

  if (roomId) {
    revalidatePath(`/data-x/lab/rooms/${roomId}`)
    redirect(
      `/data-x/lab/rooms/${roomId}?status=display-name-updated`,
    )
  }

  redirect('/data-x/lab?status=display-name-updated')
}



export async function editDataXLabMessage(formData: FormData) {
  const user = await requireSessionUser('/data-x/lab')
  const roomId = formText(formData, 'roomId')
  const messageId = formText(formData, 'messageId')
  const body = formText(formData, 'body')
  const db = getDb()

  if (
    !UUID_PATTERN.test(roomId) ||
    !UUID_PATTERN.test(messageId) ||
    body.length < 1 ||
    body.length > 2000
  ) {
    redirect(`/data-x/lab/rooms/${roomId}?status=invalid-message`)
  }

  if (!db) {
    redirect(`/data-x/lab/rooms/${roomId}?status=database-unavailable`)
  }

  const outcome = await db.transaction(async (tx) => {
    const [room] = await tx
      .select({
        id: dataxLabRooms.id,
        institutionId: dataxInstitutions.id,
      })
      .from(dataxLabRooms)
      .innerJoin(
        dataxInstitutions,
        eq(dataxLabRooms.institutionId, dataxInstitutions.id),
      )
      .where(
        and(
          eq(dataxLabRooms.id, roomId),
          eq(dataxLabRooms.status, 'active'),
          inArray(dataxInstitutions.status, ['pilot', 'active']), eq(dataxInstitutions.labAccessGranted, true),
        ),
      )
      .limit(1)

    if (!room) return 'room-unavailable' as const

    const isGlobalLabAdmin =
      hasDashboardRole(user, 'data_x_admin')

    if (!isGlobalLabAdmin) {
      const [membership] = await tx
        .select({ id: dataxInstitutionMemberships.id })
        .from(dataxInstitutionMemberships)
        .where(
          and(
            eq(dataxInstitutionMemberships.institutionId, room.institutionId),
            eq(dataxInstitutionMemberships.userId, user.id),
            eq(dataxInstitutionMemberships.status, 'active'),
          ),
        )
        .limit(1)

      if (!membership) return 'access-denied' as const
    }

    const [updatedMessage] = await tx
      .update(dataxLabMessages)
      .set({
        body,
        editedAt: new Date(),
      })
      .where(
        and(
          eq(dataxLabMessages.id, messageId),
          eq(dataxLabMessages.roomId, room.id),
          eq(dataxLabMessages.authorUserId, user.id),
          isNull(dataxLabMessages.deletedAt),
        ),
      )
      .returning({ id: dataxLabMessages.id })

    if (!updatedMessage) return 'message-not-editable' as const

    return 'updated' as const
  })

  if (outcome === 'access-denied') {
    redirect('/data-x/lab?status=access-denied')
  }

  if (outcome === 'room-unavailable') {
    redirect('/data-x/lab?status=room-unavailable')
  }

  if (outcome === 'message-not-editable') {
    redirect(`/data-x/lab/rooms/${roomId}?status=message-not-editable`)
  }

  revalidatePath(`/data-x/lab/rooms/${roomId}`)
  redirect(`/data-x/lab/rooms/${roomId}?status=message-edited`)
}


export async function deleteDataXLabMessage(formData: FormData) {
  const user = await requireSessionUser('/data-x/lab')
  const roomId = formText(formData, 'roomId')
  const messageId = formText(formData, 'messageId')
  const db = getDb()

  if (!UUID_PATTERN.test(roomId) || !UUID_PATTERN.test(messageId)) {
    redirect('/data-x/lab?status=invalid-message')
  }

  if (!db) {
    redirect(`/data-x/lab/rooms/${roomId}?status=database-unavailable`)
  }

  const isGlobalLabAdmin = hasDashboardRole(user, 'data_x_admin')

  const outcome = await db.transaction(async (tx) => {
    const [room] = await tx
      .select({
        id: dataxLabRooms.id,
        institutionId: dataxInstitutions.id,
      })
      .from(dataxLabRooms)
      .innerJoin(
        dataxInstitutions,
        eq(dataxLabRooms.institutionId, dataxInstitutions.id),
      )
      .where(
        and(
          eq(dataxLabRooms.id, roomId),
          eq(dataxLabRooms.status, 'active'),
          inArray(dataxInstitutions.status, ['pilot', 'active']), eq(dataxInstitutions.labAccessGranted, true),
        ),
      )
      .limit(1)

    if (!room) return 'room-unavailable' as const

    if (!isGlobalLabAdmin) {
      const [membership] = await tx
        .select({ id: dataxInstitutionMemberships.id })
        .from(dataxInstitutionMemberships)
        .where(
          and(
            eq(dataxInstitutionMemberships.institutionId, room.institutionId),
            eq(dataxInstitutionMemberships.userId, user.id),
            eq(dataxInstitutionMemberships.status, 'active'),
          ),
        )
        .limit(1)

      if (!membership) return 'access-denied' as const
    }

    const [message] = await tx
      .select({
        id: dataxLabMessages.id,
        authorUserId: dataxLabMessages.authorUserId,
      })
      .from(dataxLabMessages)
      .where(
        and(
          eq(dataxLabMessages.id, messageId),
          eq(dataxLabMessages.roomId, room.id),
          isNull(dataxLabMessages.deletedAt),
        ),
      )
      .limit(1)

    if (!message) return 'message-not-found' as const

    const isAuthor = message.authorUserId === user.id

    if (!isAuthor && !isGlobalLabAdmin) {
      return 'message-not-deletable' as const
    }

    const deletedAt = new Date()

    const [deletedMessage] = await tx
      .update(dataxLabMessages)
      .set({ deletedAt })
      .where(
        and(
          eq(dataxLabMessages.id, message.id),
          eq(dataxLabMessages.roomId, room.id),
          isNull(dataxLabMessages.deletedAt),
        ),
      )
      .returning({ id: dataxLabMessages.id })

    if (!deletedMessage) return 'message-not-found' as const

    await tx.insert(platformAuditLog).values({
      actorUserId: user.id,
      moduleKey: 'data_x',
      action: 'lab.message.deleted',
      entityType: 'datax_lab_message',
      entityId: message.id,
      metadata: {
        roomId: room.id,
        moderated: !isAuthor,
      },
    })

    return 'deleted' as const
  })

  if (outcome === 'access-denied') {
    redirect('/data-x/lab?status=access-denied')
  }

  if (outcome === 'room-unavailable') {
    redirect('/data-x/lab?status=room-unavailable')
  }

  if (outcome === 'message-not-found') {
    redirect(`/data-x/lab/rooms/${roomId}?status=message-not-found`)
  }

  if (outcome === 'message-not-deletable') {
    redirect(`/data-x/lab/rooms/${roomId}?status=message-not-deletable`)
  }

  revalidatePath(`/data-x/lab/rooms/${roomId}`)
  redirect(`/data-x/lab/rooms/${roomId}?status=message-deleted`)
}

export async function clearDataXLabChat(formData: FormData) {
  const user = await requireSessionUser('/data-x/lab')
  const roomId = formText(formData, 'roomId')
  const db = getDb()

  if (!UUID_PATTERN.test(roomId)) {
    redirect('/data-x/lab?status=invalid-room')
  }

  if (!db) {
    redirect(`/data-x/lab/rooms/${roomId}?status=database-unavailable`)
  }

  const isGlobalLabAdmin = hasDashboardRole(user, 'data_x_admin')

  const outcome = await db.transaction(async (tx) => {
    const [room] = await tx
      .select({
        id: dataxLabRooms.id,
        institutionId: dataxInstitutions.id,
      })
      .from(dataxLabRooms)
      .innerJoin(
        dataxInstitutions,
        eq(dataxLabRooms.institutionId, dataxInstitutions.id),
      )
      .where(
        and(
          eq(dataxLabRooms.id, roomId),
          eq(dataxLabRooms.status, 'active'),
          inArray(dataxInstitutions.status, ['pilot', 'active']), eq(dataxInstitutions.labAccessGranted, true),
        ),
      )
      .limit(1)

    if (!room) return 'room-unavailable' as const

    if (!isGlobalLabAdmin) {
      const [membership] = await tx
        .select({ id: dataxInstitutionMemberships.id })
        .from(dataxInstitutionMemberships)
        .where(
          and(
            eq(dataxInstitutionMemberships.institutionId, room.institutionId),
            eq(dataxInstitutionMemberships.userId, user.id),
            eq(dataxInstitutionMemberships.status, 'active'),
          ),
        )
        .limit(1)

      if (!membership) return 'access-denied' as const
    }

    const clearedAt = new Date()

    await tx
      .insert(dataxLabChatClears)
      .values({
        roomId: room.id,
        userId: user.id,
        clearedAt,
      })
      .onConflictDoUpdate({
        target: [
          dataxLabChatClears.roomId,
          dataxLabChatClears.userId,
        ],
        set: { clearedAt },
      })

    await tx.insert(platformAuditLog).values({
      actorUserId: user.id,
      moduleKey: 'data_x',
      action: 'lab.chat.cleared',
      entityType: 'datax_lab_room',
      entityId: room.id,
      metadata: { roomId: room.id },
    })

    return 'cleared' as const
  })

  if (outcome === 'access-denied') {
    redirect('/data-x/lab?status=access-denied')
  }

  if (outcome === 'room-unavailable') {
    redirect('/data-x/lab?status=room-unavailable')
  }

  revalidatePath(`/data-x/lab/rooms/${roomId}`)
  redirect(`/data-x/lab/rooms/${roomId}?status=chat-cleared`)
}
