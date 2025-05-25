import { User } from '@prisma/client';

export const getUserProfile = ({
  userId,
  firstName,
  lastName,
  email,
  nickname,
}: User) => {
  return {
    userId,
    firstName,
    lastName,
    email,
    nickname,
  };
};
