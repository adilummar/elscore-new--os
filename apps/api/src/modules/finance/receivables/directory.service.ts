import { Injectable } from '@nestjs/common';
import { UserStatus } from '@prisma/client';

import { PrismaService } from '../../../common/prisma/prisma.service';

/** Looks people up for assignment, alerts and display names. Works from permissions, never role names. */
@Injectable()
export class DirectoryService {
  constructor(private readonly prisma: PrismaService) {}

  /** Active users who hold `code` through any of their roles. */
  async usersWithPermission(code: string): Promise<string[]> {
    const users = await this.prisma.user.findMany({
      where: {
        status: UserStatus.ACTIVE,
        userRoles: { some: { role: { permissions: { some: { permission: { code } } } } } },
      },
      select: { id: true },
    });
    return users.map((u) => u.id);
  }

  /** "First Last" from the employee record, falling back to the email. */
  async displayNames(userIds: string[]): Promise<Map<string, string>> {
    const unique = [...new Set(userIds.filter(Boolean))];
    const map = new Map<string, string>();
    if (unique.length === 0) return map;
    const users = await this.prisma.user.findMany({
      where: { id: { in: unique } },
      select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } },
    });
    for (const u of users) {
      map.set(u.id, u.employee ? `${u.employee.firstName} ${u.employee.lastName}`.trim() : u.email);
    }
    return map;
  }

  async searchAssignees(q: string) {
    const text = q.trim();
    const users = await this.prisma.user.findMany({
      where: {
        status: UserStatus.ACTIVE,
        ...(text
          ? {
              OR: [
                { email: { contains: text, mode: 'insensitive' } },
                { employee: { firstName: { contains: text, mode: 'insensitive' } } },
                { employee: { lastName: { contains: text, mode: 'insensitive' } } },
              ],
            }
          : {}),
        employee: { isNot: null },
      },
      take: 10,
      orderBy: { email: 'asc' },
      select: { id: true, email: true, employee: { select: { firstName: true, lastName: true } } },
    });
    return users.map((u) => ({ id: u.id, name: u.employee ? `${u.employee.firstName} ${u.employee.lastName}`.trim() : u.email, email: u.email }));
  }
}
