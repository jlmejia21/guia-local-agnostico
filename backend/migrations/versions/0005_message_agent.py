"""messages.agent: agente que respondió (multiagente)

Revision ID: 0005_message_agent
Revises: 0004_itineraries
Create Date: 2026-12-22 16:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = '0005_message_agent'
down_revision: Union[str, Sequence[str], None] = '0004_itineraries'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column('messages', sa.Column('agent', sa.String(length=32), nullable=True))


def downgrade() -> None:
    op.drop_column('messages', 'agent')
