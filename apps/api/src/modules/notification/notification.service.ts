import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';

import { PrismaService } from '../../common/prisma/prisma.service';

import { fallbackAction, groupOf, openTodoIds, TODO_TYPES } from './todo';

/** To do goes back this far. */
const TODO_DAYS = 60;
const DAY_MS = 86_400_000;

/** Reads and marks the signed-in user's own rows in the existing `notifications` table. */
@Injectable()
export class NotificationService {
  constructor(private readonly prisma: PrismaService) {}

  async list(userId: string, opts: { unreadOnly?: boolean; limit?: number } = {}) {
    const limit = Math.min(Math.max(opts.limit ?? 30, 1), 100);
    const where = { recipientUserId: userId, ...(opts.unreadOnly ? { readAt: null } : {}) };
    const [items, unread] = await Promise.all([
      this.prisma.notification.findMany({ where, orderBy: { createdAt: 'desc' }, take: limit }),
      this.prisma.notification.count({ where: { recipientUserId: userId, readAt: null } }),
    ]);
    return { items, unread };
  }

  /**
   * The bell: work still to do, and updates (everything else, newest first). `unread` counts what nobody has read and still
   * matters: work that is already done, and class reminders older than a day, are not counted.
   */
  async inbox(userId: string, opts: { limit?: number; before?: string } = {}, now: Date = new Date()) {
    const limit = Math.min(Math.max(opts.limit ?? 30, 1), 100);
    const before = opts.before ? new Date(opts.before) : null;
    if (before && Number.isNaN(before.getTime())) throw new BadRequestException('before must be a date.');
    const mine = { recipientUserId: userId };
    const newest = { createdAt: 'desc' } as const;
    const candidates = await this.prisma.notification.findMany({
      where: { ...mine, type: { in: TODO_TYPES }, createdAt: { gte: new Date(now.getTime() - TODO_DAYS * DAY_MS) } },
      orderBy: newest,
      take: 500,
    });
    const open = await openTodoIds(this.prisma, candidates, userId, now);
    const todo = candidates.filter((n) => open.has(n.id));
    const [rows, unreadUpdates] = await Promise.all([
      this.prisma.notification.findMany({
        where: { ...mine, id: { notIn: [...open] }, ...(before ? { createdAt: { lt: before } } : {}) },
        orderBy: newest,
        take: limit + 1,
      }),
      this.prisma.notification.count({ where: { ...mine, readAt: null, type: { notIn: TODO_TYPES } } }),
    ]);
    const freshReminders = candidates.filter((n) => !n.readAt && !groupOf(n) && now.getTime() - n.createdAt.getTime() < DAY_MS).length;
    const view = (n: (typeof rows)[number]) => ({ ...n, action: n.action ?? fallbackAction(n) });
    return {
      todo: todo.map(view),
      // Work that is done needs no reading.
      updates: rows.slice(0, limit).map((n) => ({ ...view(n), done: groupOf(n) !== null })),
      more: rows.length > limit,
      unread: todo.filter((n) => !n.readAt).length + unreadUpdates + freshReminders,
    };
  }

  unreadCount(userId: string) {
    return this.prisma.notification.count({ where: { recipientUserId: userId, readAt: null } });
  }

  /** Only the recipient can mark a notification read; reading never alters delivery evidence. */
  async markRead(userId: string, id: string) {
    const res = await this.prisma.notification.updateMany({
      where: { id, recipientUserId: userId, readAt: null },
      data: { readAt: new Date() },
    });
    if (res.count === 0) {
      const exists = await this.prisma.notification.findFirst({ where: { id, recipientUserId: userId }, select: { id: true } });
      if (!exists) throw new NotFoundException('Notification not found');
    }
    return { id, read: true };
  }

  async markAllRead(userId: string) {
    const res = await this.prisma.notification.updateMany({
      where: { recipientUserId: userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { updated: res.count };
  }
}
