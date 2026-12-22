"""itineraries table + messages.itinerary_id (rutas estructuradas)

Revision ID: 0004_itineraries
Revises: 0003_pgvector_documents
Create Date: 2026-12-22 00:30:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = '0004_itineraries'
down_revision: Union[str, Sequence[str], None] = '0003_pgvector_documents'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        'itineraries',
        sa.Column('id', sa.String(length=100), nullable=False),
        sa.Column('user_id', sa.UUID(), nullable=False),
        sa.Column('conversation_id', sa.UUID(), nullable=True),
        sa.Column('title', sa.String(length=200), nullable=False),
        sa.Column('data', postgresql.JSONB(astext_type=sa.Text()), nullable=False),
        sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
        sa.ForeignKeyConstraint(['conversation_id'], ['conversations.id'], ondelete='SET NULL'),
        sa.ForeignKeyConstraint(['user_id'], ['users.id'], ondelete='CASCADE'),
        sa.PrimaryKeyConstraint('id'),
    )
    op.create_index(op.f('ix_itineraries_conversation_id'), 'itineraries', ['conversation_id'], unique=False)
    op.create_index(op.f('ix_itineraries_user_id'), 'itineraries', ['user_id'], unique=False)

    op.add_column('messages', sa.Column('itinerary_id', sa.String(length=100), nullable=True))
    op.create_foreign_key(
        'messages_itinerary_id_fkey',
        'messages',
        'itineraries',
        ['itinerary_id'],
        ['id'],
        ondelete='SET NULL',
    )


def downgrade() -> None:
    op.drop_constraint('messages_itinerary_id_fkey', 'messages', type_='foreignkey')
    op.drop_column('messages', 'itinerary_id')
    op.drop_index(op.f('ix_itineraries_user_id'), table_name='itineraries')
    op.drop_index(op.f('ix_itineraries_conversation_id'), table_name='itineraries')
    op.drop_table('itineraries')
