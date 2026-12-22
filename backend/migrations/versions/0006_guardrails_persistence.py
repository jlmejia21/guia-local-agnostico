"""guardrails persistence: rate_limit_hits + guardrail_counters

Revision ID: 0006_guardrails_persistence
Revises: 0005_message_agent
Create Date: 2026-12-22 18:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

# revision identifiers, used by Alembic.
revision: str = '0006_guardrails_persistence'
down_revision: Union[str, Sequence[str], None] = '0005_message_agent'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'rate_limit_hits',
        sa.Column('key', sa.String(length=200), nullable=False),
        sa.Column('hit_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
    )
    op.create_index('ix_rate_limit_hits_key_hit', 'rate_limit_hits', ['key', 'hit_at'], unique=False)

    op.create_table(
        'guardrail_counters',
        sa.Column('name', sa.String(length=100), nullable=False),
        sa.Column('count', sa.BigInteger(), nullable=False, server_default='0'),
        sa.Column('updated_at', sa.DateTime(timezone=True), server_default=sa.text('now()'), nullable=False),
        sa.PrimaryKeyConstraint('name'),
    )


def downgrade() -> None:
    op.drop_table('guardrail_counters')
    op.drop_index('ix_rate_limit_hits_key_hit', table_name='rate_limit_hits')
    op.drop_table('rate_limit_hits')
