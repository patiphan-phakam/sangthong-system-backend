import { User } from '@prisma/client';
import { last } from 'rxjs';

export const getUserProfile = ({
  userId,
  firstName,
  lastName,
  email,
}: User) => {
  return {
    userId,
    firstName,
    lastName,
    email,
  };
};
