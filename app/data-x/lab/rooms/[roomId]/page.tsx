
import Link from 'next/link'
import { notFound } from 'next/navigation'
import {
  ArrowLeft,
  MessageCircle,
} from 'lucide-react'
import {
  PageHeading,
  SectionHeading,
} from '@/components/platform/dashboard-primitives'
import { PlatformShell } from '@/components/platform/platform-shell'
import {
  hasDashboardRole,
  requireSessionUser,
} from '@/lib/auth/session'
import { getDatabaseStatus, getDb } from '@/lib/db'
import {
  dataxInstitutionMemberships,
  dataxInstitutions,
  appUsers,
  dataxLabMessages,
  dataxLabChatClears,
  dataxLabRooms,
} from '@/lib/db/schema'
import { and, eq, inArray, desc, isNull, gt } from 'drizzle-orm'
import {
  clearDataXLabChat,
  deleteDataXLabMessage,
  editDataXLabMessage,
  updateDataXLabChatDisplayName,
} from '@/app/actions/data-x-lab'
import { DataXLabMessageComposer } from '@/components/platform/datax-lab-message-composer'

export const dynamic = 'force-dynamic'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export default async function DataXLabRoomPage({
  params,
}: {
  params: Promise<{ roomId: string }>
}) {
  const user = await requireSessionUser('/data-x/lab')
  const { roomId } = await params

  if (!UUID_PATTERN.test(roomId)) notFound()

  const [databaseStatus, db] = await Promise.all([
    getDatabaseStatus(),
    Promise.resolve(getDb()),
  ])

  if (!db) {
    return (
      <PlatformShell
        active="data-x-lab"
        databaseStatus={databaseStatus}
        user={user}
      >
        <PageHeading
          eyebrow="DATA X LAB"
          title="Room unavailable"
          description="The database connection is unavailable."
        />
        <Link className="platform-nav-link" href="/data-x/lab">
          <ArrowLeft aria-hidden="true" className="platform-nav-icon" />
          Back to Data X Lab
        </Link>
      </PlatformShell>
    )
  }

  const [room] = await db
    .select({
      id: dataxLabRooms.id,
      name: dataxLabRooms.name,
      description: dataxLabRooms.description,
      institutionId: dataxInstitutions.id,
      institutionName: dataxInstitutions.name,
      institutionStatus: dataxInstitutions.status,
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

  if (!room) notFound()

  const isGlobalLabAdmin =
    hasDashboardRole(user, 'data_x_admin')

  if (!isGlobalLabAdmin) {
    const [membership] = await db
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

    if (!membership) notFound()
  }

    const [chatProfile] = await db
      .select({
        chatDisplayName: appUsers.chatDisplayName,
      })
      .from(appUsers)
      .where(eq(appUsers.id, user.id))
      .limit(1)

    const [chatClear] = await db
      .select({
         clearedAt: dataxLabChatClears.clearedAt,
      })
      .from(dataxLabChatClears)
      .where(
         and(
           eq(dataxLabChatClears.roomId, room.id),
           eq(dataxLabChatClears.userId, user.id),
         ),
      )
      .limit(1)

    const messages = await db
      .select({
        id: dataxLabMessages.id,
        body: dataxLabMessages.body,
        createdAt: dataxLabMessages.createdAt,
        editedAt: dataxLabMessages.editedAt,
        authorName: appUsers.name,
        authorChatDisplayName: appUsers.chatDisplayName,
        authorUserId: dataxLabMessages.authorUserId,
      })
      .from(dataxLabMessages)
      .innerJoin(
        appUsers,
        eq(dataxLabMessages.authorUserId, appUsers.id),
      )
      .where(
        chatClear
          ? and(
              eq(dataxLabMessages.roomId, room.id),
              isNull(dataxLabMessages.deletedAt),
              gt(dataxLabMessages.createdAt, chatClear.clearedAt),
            )
          : and(
              eq(dataxLabMessages.roomId, room.id),
              isNull(dataxLabMessages.deletedAt),
            ),
      )

  return (
    <PlatformShell
      active="data-x-lab"
      databaseStatus={databaseStatus}
      user={user}
    >
      <PageHeading
        eyebrow="DATA X LAB Â· ROOM"
        title={room.name}
        description={room.description || 'Collaborate and learn in this Lab room.'}
        status={
          <span className="page-status">
            {room.institutionName}
          </span>
        }
      />

      <section className="surface-card">
        <SectionHeading
          eyebrow="ROOM OVERVIEW"
          title="Welcome to your Lab room"
          description={`This room belongs to ${room.institutionName}.`}
        />

        <p className="form-note">
          Your access has been checked against the institution's active
          membership records.
        </p>
      </section>


      <section className="surface-card">
        <SectionHeading
          eyebrow="DISCUSSIONS"
          title="Room chat"
          description="Share project updates, ask questions and collaborate with authorised members."
        />

        <form
           action={updateDataXLabChatDisplayName}
           className="dashboard-form datax-lab-room-form"
        >

           <input type="hidden" name="roomId" value={room.id} />

           <label htmlFor="lab-chat-display-name">
              Your chat display name
           </label>

           <input
              id="lab-chat-display-name"
              name="displayName"
              defaultValue={
                chatProfile?.chatDisplayName?.trim() || user.name
              }
              maxLength={40}
              minLength={1}
              placeholder="Enter the name others will see"
              required
           />

           <p className="form-note">
              This name appears in Lab chat only. Your account name and login
              details remain unchanged.
           </p>

           <button type="submit">
              Save display name
           </button>

        </form>

        <form
          action={clearDataXLabChat}
          className="dashboard-form datax-lab-room-form"
        >
          <input type="hidden" name="roomId" value={room.id} />

          <p className="form-note">
            Clear earlier messages from your view only. Other room members
            will still see their messages.
          </p>

          <button type="submit">Clear my chat</button>
        </form>

        <div className="datax-lab-chat">

          {messages.length === 0 ? (
            <div className="foundation-card">
              <MessageCircle aria-hidden="true" />
              <h2>Start the conversation</h2>
              <p>
                No messages yet. Send the first message to your Lab room.
              </p>
            </div>
          ) : (
            <div className="datax-lab-message-list">
              {messages.map((message) => (
                <article
                  className={
                    message.authorUserId === user.id
                    ? 'datax-lab-message datax-lab-message-own'
                    : 'datax-lab-message datax-lab-message-other'
                  }
                >
                  <div className="datax-lab-message-heading">
                    <strong>
                      {message.authorChatDisplayName?.trim() || message.authorName}
                      {message.authorUserId === user.id ? ' (You)' : ''}
                    </strong>
                    <time dateTime={message.createdAt.toISOString()}>
                      {message.createdAt.toLocaleString()}
                    </time>
                  </div>
                  <p>{message.body}</p>

                  {message.editedAt && (
                    <p className="form-note">
                      Edited {message.editedAt.toLocaleString()}
                    </p>
                  )}

                  {message.authorUserId === user.id && (
                    <details className="datax-lab-edit-message">
                      <summary>Edit your message</summary>

                      <form
                        action={editDataXLabMessage}
                        className="dashboard-form"
                      >

                        <input
                           type="hidden"
                           name="roomId"
                           value={room.id}
                        />

                        <input
                           type="hidden"
                           name="messageId"
                           value={message.id}
                        />

                        <label htmlFor={`edit-message-${message.id}`}>
                           Message text
                        </label>

                        <textarea
                           id={`edit-message-${message.id}`}
                           name="body"
                           defaultValue={message.body}
                           maxLength={2000}
                           minLength={1}
                           required
                           rows={3}
                        />

                        <button type="submit">Save changes</button>
                      </form>
                    </details>
                )}


                  {(message.authorUserId === user.id || isGlobalLabAdmin) && (
                    <form
                      action={deleteDataXLabMessage}
                      className="dashboard-form"
                    >
                      <input
                        type="hidden"
                        name="roomId"
                        value={room.id}
                      />
                      <input
                        type="hidden"
                        name="messageId"
                        value={message.id}
                      />
                      <button type="submit">
                        {message.authorUserId === user.id
                          ? 'Delete your message'
                          : 'Moderate: delete message'}
                      </button>
                    </form>
                  )}

                </article>
              ))}
            </div>
          )}

          <DataXLabMessageComposer roomId={room.id} />
        </div>
      </section>


      <Link className="platform-nav-link" href="/data-x/lab">
        <ArrowLeft aria-hidden="true" className="platform-nav-icon" />
        Back to Data X Lab
      </Link>
    </PlatformShell>
  )
}
